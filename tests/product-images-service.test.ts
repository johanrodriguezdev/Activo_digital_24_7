import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { LocalFileStorage } from "@/server/integrations/storage/local";
import {
  addProductImageUpload,
  addProductImageUrl,
  deleteProductImage,
  detectImageType,
  getStoredProductImage,
  imageResponseHeaders,
  listProductImages,
  sanitizeDisplayFileName,
  setPrimaryImage,
  updateImageAlt,
  validateImageUpload,
} from "@/server/modules/products/images";
import { createProduct, getProduct } from "@/server/modules/products/service";
import { addMember, createTestTenant } from "./helpers";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const text = (value: string) => new TextEncoder().encode(value);

const productInput = { name: "Lámpara", type: "PHYSICAL", currency: "COP", price: "89000", unitCost: "30000" };

/** Todos los archivos que hay bajo la raíz (recursivo). */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("validación de imágenes (CA-21)", () => {
  it("detecta JPEG, PNG y WebP por su firma", () => {
    expect(detectImageType(JPEG)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(detectImageType(PNG)).toEqual({ mime: "image/png", ext: "png" });
    expect(detectImageType(WEBP)).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("rechaza SVG, HTML, GIF, PDF y vacío aunque se renombren", () => {
    const cases: [Uint8Array, string][] = [
      [text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), "Formato no admitido"],
      [text("<!doctype html><html><script>alert(1)</script></html>"), "Formato no admitido"],
      [text("GIF89a"), "Formato no admitido"],
      [text("%PDF-1.7"), "Formato no admitido"],
      [text("RIFF0000WAVE"), "Formato no admitido"],
      [new Uint8Array(), "El archivo está vacío."],
    ];
    for (const [bytes, message] of cases) {
      const error = thrown(() => validateImageUpload(bytes));
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).fieldErrors?.file?.[0]).toContain(message);
    }
  });

  it("rechaza 5 MB + 1 byte y admite exactamente 5 MB", () => {
    const max = new Uint8Array(5_242_880);
    max.set(PNG);
    expect(validateImageUpload(max).mime).toBe("image/png");
    const over = new Uint8Array(5_242_881);
    over.set(PNG);
    const error = thrown(() => validateImageUpload(over));
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors?.file?.[0]).toBe("La imagen pesa 5,0 MB. El máximo es 5 MB.");
  });

  it("sanea el nombre que se muestra", () => {
    expect(sanitizeDisplayFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDisplayFileName("C:\\fotos\\mi foto.jpg")).toBe("mi foto.jpg");
    expect(sanitizeDisplayFileName("a\u0000b\u001fc\u007f\u0085.png")).toBe("abc.png");
    expect(sanitizeDisplayFileName("x".repeat(300))).toHaveLength(120);
    expect(sanitizeDisplayFileName("   ")).toBe("imagen");
  });

  it("imageResponseHeaders fija tipo de la lista blanca, nosniff, sandbox y caché privada (CA-23)", () => {
    const headers = imageResponseHeaders("image/png", "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e.png", 12);
    expect(Object.fromEntries(headers.entries())).toEqual({
      "content-type": "image/png",
      "content-length": "12",
      "x-content-type-options": "nosniff",
      "content-disposition": 'inline; filename="3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e.png"',
      "content-security-policy": "default-src 'none'; img-src 'self'; sandbox",
      "cache-control": "private, max-age=300",
      "cross-origin-resource-policy": "same-origin",
    });
    expect(imageResponseHeaders("image/svg+xml", "x.svg", 1).get("content-type")).toBe("application/octet-stream");
    expect(imageResponseHeaders("image/png", 'x"; y=.png', 1).get("content-disposition")).toBe('inline; filename="xy.png"');
  });
});

describe("imágenes de producto (servicio)", () => {
  let imagesRoot: string;
  let images: LocalFileStorage;

  beforeAll(async () => {
    imagesRoot = await mkdtemp(path.join(os.tmpdir(), "aros-images-"));
    images = new LocalFileStorage(imagesRoot);
  });

  afterAll(async () => {
    await rm(imagesRoot, { recursive: true, force: true });
  });

  it("sube JPG, PNG y WebP con nombre generado y audita sin el contenido (CA-20, CA-22)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    const before = (await filesUnder(imagesRoot)).length;
    const jpg = await addProductImageUpload(ctx, product.id, { bytes: JPEG, fileName: "../../foto móvil.png", altText: "Lámpara encendida" }, { storage: images });
    await addProductImageUpload(ctx, product.id, { bytes: PNG, fileName: "b.png" }, { storage: images });
    await addProductImageUpload(ctx, product.id, { bytes: WEBP, fileName: "c.webp" }, { storage: images });

    // El tipo es el detectado, no el de la extensión.
    expect(jpg).toMatchObject({ mimeType: "image/jpeg", fileName: "foto móvil.png", sizeBytes: JPEG.byteLength, altText: "Lámpara encendida", position: 0 });
    expect(jpg.storageKey).toMatch(new RegExp(`^org/${ctx.organizationId}/products/${product.id}/[0-9a-f-]{36}\\.jpg$`));
    expect(jpg.storageKey).not.toContain("foto");
    expect((await filesUnder(imagesRoot)).length).toBe(before + 3);
    expect((await listProductImages(ctx, product.id)).map((a) => a.position)).toEqual([0, 1, 2]);

    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.image.create" }, orderBy: { createdAt: "asc" } });
    expect(log.metadata).toEqual({ fileName: "foto móvil.png", mimeType: "image/jpeg", sizeBytes: JPEG.byteLength, external: false });
  });

  it("un archivo rechazado no crea fila ni archivo (CA-21)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    const before = (await filesUnder(imagesRoot)).length;
    await expect(addProductImageUpload(ctx, product.id, { bytes: text("<svg></svg>"), fileName: "logo.png" }, { storage: images })).rejects.toBeInstanceOf(ValidationError);
    await expect(addProductImageUpload(ctx, product.id, { bytes: new Uint8Array(), fileName: "vacio.jpg" }, { storage: images })).rejects.toBeInstanceOf(ValidationError);
    expect(await db.productAsset.count({ where: { productId: product.id } })).toBe(0);
    expect((await filesUnder(imagesRoot)).length).toBe(before);
  });

  it("entrega el archivo solo a la organización dueña y nunca una imagen externa (CA-23, CA-28)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    const asset = await addProductImageUpload(ctx, product.id, { bytes: PNG, fileName: "a.png" }, { storage: images });
    const stored = await getStoredProductImage(ctx, asset.id, { storage: images });
    expect(stored.mime).toBe("image/png");
    expect(stored.body).toEqual(PNG);
    expect(stored.downloadName).toMatch(/^[0-9a-f-]{36}\.png$/);
    const viewer = await addMember(ctx, "VIEWER");
    await expect(getStoredProductImage(viewer, asset.id, { storage: images })).resolves.toMatchObject({ mime: "image/png" });

    const other = await createTestTenant();
    await expect(getStoredProductImage(other, asset.id, { storage: images })).rejects.toBeInstanceOf(NotFoundError);
    await expect(addProductImageUpload(other, product.id, { bytes: PNG, fileName: "x.png" }, { storage: images })).rejects.toBeInstanceOf(NotFoundError);
    await expect(addProductImageUrl(other, { productId: product.id, url: "https://cdn.example.com/a.jpg" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(setPrimaryImage(other, asset.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateImageAlt(other, { assetId: asset.id, altText: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteProductImage(other, asset.id, { storage: images })).rejects.toBeInstanceOf(NotFoundError);
    await expect(listProductImages(other, product.id)).rejects.toBeInstanceOf(NotFoundError);

    const external = await addProductImageUrl(ctx, { productId: product.id, url: "https://cdn.example.com/a.jpg" });
    await expect(getStoredProductImage(ctx, external.id, { storage: images })).rejects.toBeInstanceOf(NotFoundError);

    // Si el archivo desaparece, también 404.
    await images.delete(asset.storageKey);
    await expect(getStoredProductImage(ctx, asset.id, { storage: images })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("añade imágenes por URL https sin descargarlas y rechaza las inseguras (CA-24, CA-25)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const asset = await addProductImageUrl(ctx, { productId: product.id, url: "https://cdn.example.com/img/a.jpg?v=2", altText: "" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    expect(asset).toMatchObject({
      externalUrl: "https://cdn.example.com/img/a.jpg?v=2",
      storageKey: "",
      mimeType: "",
      sizeBytes: 0,
      fileName: "cdn.example.com",
      altText: null,
    });
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: product.id, action: "product.image.create" } });
    expect(log.metadata).toEqual({ fileName: "cdn.example.com", mimeType: null, sizeBytes: 0, external: true });

    const bad = [
      "http://cdn.example.com/a.jpg",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "file:///etc/passwd",
      "https://u:p@cdn.example.com/a.jpg",
      `https://cdn.example.com/${"a".repeat(2000)}`,
    ];
    for (const url of bad) {
      await expect(addProductImageUrl(ctx, { productId: product.id, url }), url).rejects.toBeInstanceOf(ValidationError);
    }
    const error = await addProductImageUrl(ctx, { productId: product.id, url: "http://x.example.com/a.jpg" }).catch((e: unknown) => e);
    expect((error as ValidationError).fieldErrors?.url).toEqual(["La URL de una imagen debe empezar por https://"]);
  });

  it("marca principal renumerando y borra fila y archivo; la externa no toca el disco (CA-26)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    const first = await addProductImageUpload(ctx, product.id, { bytes: JPEG, fileName: "a.jpg" }, { storage: images });
    const external = await addProductImageUrl(ctx, { productId: product.id, url: "https://cdn.example.com/b.jpg" });
    const third = await addProductImageUpload(ctx, product.id, { bytes: PNG, fileName: "c.png" }, { storage: images });

    await setPrimaryImage(ctx, third.id);
    expect((await getProduct(ctx, product.id)).assets.map((a) => a.id)).toEqual([third.id, first.id, external.id]);
    expect((await listProductImages(ctx, product.id)).map((a) => a.position)).toEqual([0, 1, 2]);
    expect(await db.auditLog.count({ where: { entityId: product.id, action: "product.image.primary" } })).toBe(1);

    await updateImageAlt(ctx, { assetId: first.id, altText: "Vista lateral" });
    expect((await db.productAsset.findUniqueOrThrow({ where: { id: first.id } })).altText).toBe("Vista lateral");

    await deleteProductImage(ctx, third.id, { storage: images });
    expect(await images.read(third.storageKey)).toBeNull();
    expect(await db.productAsset.count({ where: { id: third.id } })).toBe(0);

    const deleteSpy = vi.spyOn(images, "delete");
    await deleteProductImage(ctx, external.id, { storage: images });
    expect(deleteSpy).not.toHaveBeenCalled();
    deleteSpy.mockRestore();
    expect(await db.auditLog.count({ where: { entityId: product.id, action: "product.image.delete" } })).toBe(2);

    // Un fallo al borrar el archivo no rompe la acción: la fila ya no existe y el error queda en el log.
    const failing = new LocalFileStorage(imagesRoot);
    failing.delete = async () => {
      throw new Error("disco");
    };
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(deleteProductImage(ctx, first.id, { storage: failing })).resolves.toMatchObject({ id: first.id });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
    expect(await db.productAsset.count({ where: { productId: product.id } })).toBe(0);
  });

  it("no supera 10 imágenes ni con subidas simultáneas y no deja archivos huérfanos (CA-27)", async () => {
    const ctx = await createTestTenant();
    const product = await createProduct(ctx, productInput);
    for (let i = 0; i < 8; i++) await addProductImageUrl(ctx, { productId: product.id, url: `https://cdn.example.com/${i}.jpg` });
    await addProductImageUpload(ctx, product.id, { bytes: JPEG, fileName: "9.jpg" }, { storage: images });
    const before = (await filesUnder(imagesRoot)).length;

    const results = await Promise.allSettled(
      [JPEG, PNG, WEBP].map((bytes, i) => addProductImageUpload(ctx, product.id, { bytes, fileName: `x${i}` }, { storage: images })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(2);
    for (const r of rejected) expect((r.reason as ValidationError).fieldErrors?.file?.[0]).toContain("máximo de 10 imágenes");
    expect(await db.productAsset.count({ where: { productId: product.id } })).toBe(10);
    // Solo queda el archivo de la subida aceptada.
    expect((await filesUnder(imagesRoot)).length).toBe(before + 1);
    await expect(addProductImageUrl(ctx, { productId: product.id, url: "https://cdn.example.com/11.jpg" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("un lector puede ver las imágenes pero no modificarlas (CA-27)", async () => {
    const owner = await createTestTenant();
    const viewer = await addMember(owner, "VIEWER");
    const product = await createProduct(owner, productInput);
    const asset = await addProductImageUrl(owner, { productId: product.id, url: "https://cdn.example.com/a.jpg" });
    expect(await listProductImages(viewer, product.id)).toHaveLength(1);
    await expect(addProductImageUpload(viewer, product.id, { bytes: PNG, fileName: "a.png" }, { storage: images })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addProductImageUrl(viewer, { productId: product.id, url: "https://cdn.example.com/b.jpg" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setPrimaryImage(viewer, asset.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateImageAlt(viewer, { assetId: asset.id, altText: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteProductImage(viewer, asset.id, { storage: images })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
