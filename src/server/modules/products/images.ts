import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ProductAsset } from "@/generated/prisma/client";
import { formatBytes } from "@/lib/format";
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_PRODUCT, isExternalAsset } from "@/lib/product-images";
import { db, type Tx } from "@/server/db";
import { audit } from "@/server/audit";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { getFileStorage } from "@/server/integrations/storage";
import type { FileStorage } from "@/server/integrations/types";
import { assertCan, type TenantContext } from "@/server/permissions";
import { referencedProductImageIds } from "../sales-pages/content";
import { getPublishedPage } from "../sales-pages/service";
import { id, optionalText, safeUrl } from "@/server/validation";

// Imágenes de producto (fase D). Archivos subidos: tipo por «magic bytes», nombre generado en el
// servidor y guardados fuera de `public/`. Imágenes externas: solo se guarda la URL https; el
// servidor nunca la descarga (no hay `fetch` hacia URLs del usuario).

export { MAX_IMAGES_PER_PRODUCT };

export type ImageType = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

const ALLOWED_MIME = new Set<string>(["image/jpeg", "image/png", "image/webp"]);

const TYPE_ERROR = "Formato no admitido. Usa JPG, PNG o WebP (SVG y GIF no se admiten).";
const MAX_REACHED = `Has llegado al máximo de ${MAX_IMAGES_PER_PRODUCT} imágenes. Elimina una para añadir otra.`;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  if (bytes.byteLength < offset + signature.length) return false;
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

/** Tipo real del archivo según su firma. Cualquier otro contenido (SVG, GIF, HTML, PDF…) → null. */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  // RIFF + 4 bytes de tamaño + WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { mime: "image/webp", ext: "webp" };
  return null;
}

/** Valida los bytes realmente leídos (no `file.size`): vacío, tamaño máximo y tipo. */
export function validateImageUpload(bytes: Uint8Array): ImageType {
  const fail = (message: string) => new ValidationError(message, { file: [message] });
  if (bytes.byteLength === 0) throw fail("El archivo está vacío.");
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw fail(`La imagen pesa ${formatBytes(bytes.byteLength)}. El máximo es ${MAX_IMAGE_BYTES / 1_048_576} MB.`);
  }
  const type = detectImageType(bytes);
  if (!type) throw fail(TYPE_ERROR);
  return type;
}

/** Nombre original solo para mostrar: sin rutas ni caracteres de control, máximo 120 caracteres. */
export function sanitizeDisplayFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "";
  // Se quitan los caracteres de control (C0, DEL y C1) recorriendo el texto, sin expresiones con controles.
  const printable = Array.from(base)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code > 0x1f && (code < 0x7f || code > 0x9f);
    })
    .join("");
  const clean = printable.replace(/\s+/g, " ").trim().slice(0, 120).trim();
  return clean || "imagen";
}

export interface UploadedImage {
  bytes: Uint8Array;
  fileName: string;
  altText?: string | null;
}

const altTextSchema = optionalText(200);

export const imageUrlInputSchema = z.object({
  productId: id,
  url: safeUrl({ httpsOnly: true }),
  altText: altTextSchema,
});

export const imageAltInputSchema = z.object({
  assetId: id,
  altText: altTextSchema,
});

type Deps = { storage?: FileStorage };

function auditMetadata(asset: Pick<ProductAsset, "fileName" | "mimeType" | "sizeBytes" | "externalUrl">) {
  return { fileName: asset.fileName, mimeType: asset.mimeType || null, sizeBytes: asset.sizeBytes, external: isExternalAsset(asset) };
}

/**
 * Bloquea la fila del producto (evita superar el máximo con altas simultáneas), comprueba que es de
 * la organización y devuelve la siguiente posición libre.
 */
async function lockProductForNewImage(tx: Tx, ctx: TenantContext, productId: string, field: "file" | "url") {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Product" WHERE id = ${productId} AND "organizationId" = ${ctx.organizationId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError("El producto");
  const existing = await tx.productAsset.aggregate({ where: { productId, kind: "IMAGE" }, _count: true, _max: { position: true } });
  if (existing._count >= MAX_IMAGES_PER_PRODUCT) throw new ValidationError(MAX_REACHED, { [field]: [MAX_REACHED] });
  return (existing._max.position ?? -1) + 1;
}

export async function addProductImageUpload(ctx: TenantContext, productId: string, file: UploadedImage, deps: Deps = {}): Promise<ProductAsset> {
  assertCan(ctx, "data:write");
  const type = validateImageUpload(file.bytes);
  const altText = parseInput(altTextSchema, file.altText ?? null);
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");

  const storage = deps.storage ?? getFileStorage();
  const key = `org/${ctx.organizationId}/products/${product.id}/${randomUUID()}.${type.ext}`;
  // Primero el archivo y después la fila; si la transacción falla, se borra el archivo.
  await storage.put(key, file.bytes, type.mime);
  try {
    return await db.$transaction(async (tx) => {
      const position = await lockProductForNewImage(tx, ctx, product.id, "file");
      const asset = await tx.productAsset.create({
        data: {
          productId: product.id,
          kind: "IMAGE",
          storageKey: key,
          fileName: sanitizeDisplayFileName(file.fileName),
          mimeType: type.mime,
          sizeBytes: file.bytes.byteLength,
          altText,
          position,
        },
      });
      await audit(ctx, { action: "product.image.create", entityType: "Product", entityId: product.id, metadata: auditMetadata(asset) }, tx);
      return asset;
    });
  } catch (error) {
    await storage.delete(key).catch((cleanupError: unknown) => console.error(`[product-image] no se pudo borrar ${key}`, cleanupError));
    throw error;
  }
}

/** Imagen por URL https (S-2): centinelas storageKey = "", mimeType = "", sizeBytes = 0, fileName = dominio. */
export async function addProductImageUrl(ctx: TenantContext, input: unknown): Promise<ProductAsset> {
  assertCan(ctx, "data:write");
  const data = parseInput(imageUrlInputSchema, input);
  const host = new URL(data.url).host;
  return db.$transaction(async (tx) => {
    const position = await lockProductForNewImage(tx, ctx, data.productId, "url");
    const asset = await tx.productAsset.create({
      data: {
        productId: data.productId,
        kind: "IMAGE",
        storageKey: "",
        fileName: host.slice(0, 120),
        mimeType: "",
        sizeBytes: 0,
        externalUrl: data.url,
        altText: data.altText,
        position,
      },
    });
    await audit(ctx, { action: "product.image.create", entityType: "Product", entityId: data.productId, metadata: auditMetadata(asset) }, tx);
    return asset;
  });
}

/**
 * Imágenes por URL https de un producto recién creado, dentro de su transacción (importar un candidato
 * de Descubrir). Descarta las URL no válidas, crea como máximo 10 y audita cada una. El producto debe
 * ser de la organización. Devuelve cuántas se crearon.
 */
export async function addExternalImagesInTx(ctx: TenantContext, tx: Tx, productId: string, urls: string[]): Promise<number> {
  const product = await tx.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  const httpsUrl = safeUrl({ httpsOnly: true });
  const valid = urls.filter((url) => httpsUrl.safeParse(url).success).slice(0, MAX_IMAGES_PER_PRODUCT);
  for (const [position, url] of valid.entries()) {
    const asset = await tx.productAsset.create({
      data: { productId: product.id, kind: "IMAGE", storageKey: "", fileName: new URL(url).host.slice(0, 120), mimeType: "", sizeBytes: 0, externalUrl: url, position },
    });
    await audit(ctx, { action: "product.image.create", entityType: "Product", entityId: product.id, metadata: auditMetadata(asset) }, tx);
  }
  return valid.length;
}

async function findImage(ctx: TenantContext, assetId: string) {
  const asset = await db.productAsset.findFirst({ where: { id: assetId, kind: "IMAGE", product: { organizationId: ctx.organizationId } } });
  if (!asset) throw new NotFoundError("La imagen");
  return asset;
}

/** La principal es la de menor posición: se renumera [elegida, …resto por posición] como 0..n−1. */
export async function setPrimaryImage(ctx: TenantContext, assetId: string): Promise<void> {
  assertCan(ctx, "data:write");
  const asset = await findImage(ctx, assetId);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${asset.productId} FOR UPDATE`;
    const images = await tx.productAsset.findMany({
      where: { productId: asset.productId, kind: "IMAGE" },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    const ordered = [asset.id, ...images.map((image) => image.id).filter((imageId) => imageId !== asset.id)];
    for (const [position, imageId] of ordered.entries()) {
      await tx.productAsset.update({ where: { id: imageId }, data: { position } });
    }
    await audit(ctx, { action: "product.image.primary", entityType: "Product", entityId: asset.productId, metadata: auditMetadata(asset) }, tx);
  });
}

export async function updateImageAlt(ctx: TenantContext, input: unknown): Promise<void> {
  assertCan(ctx, "data:write");
  const data = parseInput(imageAltInputSchema, input);
  const asset = await findImage(ctx, data.assetId);
  await db.$transaction(async (tx) => {
    await tx.productAsset.update({ where: { id: asset.id }, data: { altText: data.altText } });
    await audit(
      ctx,
      { action: "product.image.update", entityType: "Product", entityId: asset.productId, metadata: { ...auditMetadata(asset), altText: data.altText !== null } },
      tx,
    );
  });
}

/** Borra la fila y después el archivo; si el archivo no se puede borrar, solo se registra. */
export async function deleteProductImage(ctx: TenantContext, assetId: string, deps: Deps = {}): Promise<ProductAsset> {
  assertCan(ctx, "data:write");
  const asset = await findImage(ctx, assetId);
  await db.$transaction(async (tx) => {
    await tx.productAsset.delete({ where: { id: asset.id } });
    await audit(ctx, { action: "product.image.delete", entityType: "Product", entityId: asset.productId, metadata: auditMetadata(asset) }, tx);
  });
  if (!isExternalAsset(asset) && asset.storageKey) {
    try {
      await (deps.storage ?? getFileStorage()).delete(asset.storageKey);
    } catch (error) {
      console.error(`[product-image] no se pudo borrar el archivo de la imagen ${asset.id}`, error);
    }
  }
  return asset;
}

export async function listProductImages(ctx: TenantContext, productId: string): Promise<ProductAsset[]> {
  assertCan(ctx, "data:read");
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!product) throw new NotFoundError("El producto");
  return db.productAsset.findMany({ where: { productId: product.id, kind: "IMAGE" }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
}

/**
 * Archivo de una imagen subida de la organización. Cualquier fallo (otra organización, imagen
 * externa, archivo ausente o tipo que ya no coincide) es `NotFoundError`, para responder 404 sin pistas.
 */
export async function getStoredProductImage(
  ctx: TenantContext,
  assetId: string,
  deps: Deps = {},
): Promise<{ body: Uint8Array; mime: ImageType["mime"]; downloadName: string }> {
  assertCan(ctx, "data:read");
  const asset = await db.productAsset.findFirst({
    where: { id: assetId, kind: "IMAGE", externalUrl: null, storageKey: { not: "" }, product: { organizationId: ctx.organizationId } },
  });
  return readStoredImage(asset, deps);
}

/**
 * Imagen subida que muestra una página publicada (sin sesión). Solo se sirve si la página está publicada
 * y se puede mostrar, la imagen es del producto de la página y alguna sección activa la usa. Cualquier
 * otro caso es `NotFoundError`: no permite recorrer las imágenes privadas de la organización.
 */
export async function getPublishedPageImage(orgSlug: string, pageSlug: string, assetId: string, deps: Deps = {}) {
  const page = await getPublishedPage(orgSlug, pageSlug);
  if (!page || !referencedProductImageIds(page.sections.map((s) => ({ enabled: true, content: s.content }))).includes(assetId)) throw new NotFoundError("La imagen");
  const asset = await db.productAsset.findFirst({
    where: { id: assetId, kind: "IMAGE", externalUrl: null, storageKey: { not: "" }, productId: page.productId, product: { organizationId: page.organizationId } },
  });
  return readStoredImage(asset, deps);
}

async function readStoredImage(asset: ProductAsset | null, deps: Deps) {
  if (!asset || !ALLOWED_MIME.has(asset.mimeType)) throw new NotFoundError("La imagen");
  let body: Uint8Array | null;
  try {
    body = await (deps.storage ?? getFileStorage()).read(asset.storageKey);
  } catch {
    throw new NotFoundError("La imagen");
  }
  // Lista blanca revalidada al servir: el contenido debe seguir siendo del tipo guardado.
  const type = body ? detectImageType(body) : null;
  if (!body || !type || type.mime !== asset.mimeType) throw new NotFoundError("La imagen");
  return { body, mime: type.mime as ImageType["mime"], downloadName: asset.storageKey.split("/").pop() ?? `${asset.id}.${type.ext}` };
}

/** Cabeceras de entrega de un archivo subido: tipo de la lista blanca, sin rastreo de tipo y CSP con sandbox. */
export function imageResponseHeaders(mime: string, downloadName: string, size: number, cache = "private, max-age=300"): Headers {
  const safeName = downloadName.replace(/[^A-Za-z0-9._-]/g, "");
  return new Headers({
    "Content-Type": ALLOWED_MIME.has(mime) ? mime : "application/octet-stream",
    "Content-Length": String(size),
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="${safeName || "imagen"}"`,
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
    "Cache-Control": cache,
    "Cross-Origin-Resource-Policy": "same-origin",
  });
}
