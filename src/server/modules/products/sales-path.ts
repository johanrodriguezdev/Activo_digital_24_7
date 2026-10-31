import "server-only";
import { dec, type DecimalInput } from "@/lib/money";
import { db } from "@/server/db";
import { NotFoundError } from "@/server/errors";
import { publicPagePath } from "@/server/modules/sales-pages/service";
import { assertCan, type TenantContext } from "@/server/permissions";

/**
 * Ruta a la venta de un producto: lo que falta entre tener el producto registrado y venderlo.
 * Cinco pasos calculados solo con datos guardados; las ventas cuentan únicamente pedidos REAL
 * confirmados o entregados (los de prueba o demostración no son una venta).
 */
export type SalesPathKey = "ficha" | "oferta" | "pagina" | "publicada" | "venta";

export interface SalesPathStep {
  key: SalesPathKey;
  label: string;
  done: boolean;
  /** Estado intermedio: hay algo esperando a una persona (aprobación pendiente). */
  waiting: boolean;
  detail: string;
  href: string;
  /** Texto del botón cuando es el siguiente paso. */
  action: string;
}

export const SALES_PATH_LABELS: Record<SalesPathKey, string> = {
  ficha: "Ficha completa",
  oferta: "Oferta aprobada",
  pagina: "Página de venta",
  publicada: "Página publicada",
  venta: "Primera venta",
};

const SOLD_STATUSES = ["CONFIRMED", "FULFILLED"] as const;

/** Datos de la ficha que faltan para vender (y para que la IA escriba con datos reales). */
export function productSheetMissing(product: { price: DecimalInput; description: string | null }) {
  return [
    dec(product.price).gt(0) ? null : "precio",
    product.description?.trim() ? null : "descripción",
  ].filter((m): m is string => m !== null);
}

/** Ruta completa de la ficha del producto, con el detalle y la acción de cada paso. */
export async function getProductSalesPath(ctx: TenantContext, productId: string) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const product = await db.product.findFirst({
    where: { id: productId, ...org },
    select: { id: true, price: true, description: true },
  });
  if (!product) throw new NotFoundError("El producto");
  const [offers, pages, sales, organization] = await Promise.all([
    db.offer.findMany({
      where: { ...org, productId, status: { not: "ARCHIVED" } },
      select: { id: true, name: true, status: true, currentVersionId: true },
      orderBy: { updatedAt: "desc" },
    }),
    db.salesPage.findMany({
      where: { ...org, productId, status: { not: "ARCHIVED" } },
      select: { id: true, title: true, slug: true, status: true, simulated: true, funnelId: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    }),
    db.orderItem.count({ where: { productId, order: { ...org, dataOrigin: "REAL", status: { in: [...SOLD_STATUSES] } } } }),
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { slug: true, requireApprovalToPublish: true } }),
  ]);

  const missing = productSheetMissing(product);
  const approved = offers.find((o) => o.currentVersionId !== null) ?? null;
  const pendingOffer = offers.find((o) => o.status === "PENDING_APPROVAL") ?? null;
  const published = pages.find((p) => p.status === "PUBLISHED") ?? null;
  const pendingPage = pages.find((p) => p.status === "PENDING_APPROVAL") ?? null;
  const draft = pages.find((p) => p.status === "DRAFT") ?? null;
  const funnelId = pages.find((p) => p.funnelId)?.funnelId ?? null;

  const steps: SalesPathStep[] = [
    {
      key: "ficha",
      label: SALES_PATH_LABELS.ficha,
      done: missing.length === 0,
      waiting: false,
      detail: missing.length ? `Falta: ${missing.join(", ")}. La IA escribe mejor con datos reales.` : "Precio y descripción listos para vender.",
      href: `/productos/${product.id}/editar`,
      action: "Completar la ficha",
    },
    {
      key: "oferta",
      label: SALES_PATH_LABELS.oferta,
      done: approved !== null,
      waiting: approved === null && pendingOffer !== null,
      detail: approved
        ? `«${approved.name}» es la oferta que usan las páginas.`
        : pendingOffer
          ? `«${pendingOffer.name}» espera tu aprobación.`
          : "Precio y condiciones que verá el cliente. La IA puede proponerla.",
      href: approved ? `/ofertas/${approved.id}` : pendingOffer ? `/ofertas/${pendingOffer.id}` : `/ofertas/nueva?producto=${product.id}`,
      action: pendingOffer && !approved ? "Revisar la oferta" : "Crear la oferta",
    },
    {
      key: "pagina",
      label: SALES_PATH_LABELS.pagina,
      done: pages.length > 0,
      waiting: false,
      detail: pages.length
        ? `${pages.length} ${pages.length === 1 ? "página creada" : "páginas creadas"}${funnelId ? " en un embudo" : ""}.`
        : "Con IA: oferta, diseño y texto en borrador, en un solo paso.",
      href: pages.length ? (funnelId ? `/embudos/${funnelId}` : `/paginas/${pages[0]!.id}`) : `/embudos/nuevo?producto=${product.id}`,
      action: "Crear embudo con IA",
    },
    {
      key: "publicada",
      label: SALES_PATH_LABELS.publicada,
      done: published !== null,
      waiting: published === null && pendingPage !== null,
      detail: published
        ? `Visible en ${publicPagePath(organization.slug, published.slug)}.`
        : pendingPage
          ? `«${pendingPage.title}» espera aprobación para publicarse.`
          : draft
            ? `«${draft.title}» está en borrador: revísala y publícala.`
            : "Cuando tengas una página, publícala para recibir visitas.",
      href: published
        ? publicPagePath(organization.slug, published.slug)
        : pendingPage
          ? `/paginas/${pendingPage.id}`
          : draft
            ? `/paginas/${draft.id}`
            : `/embudos/nuevo?producto=${product.id}`,
      action: draft || pendingPage ? "Revisar y publicar" : "Crear embudo con IA",
    },
    {
      key: "venta",
      label: SALES_PATH_LABELS.venta,
      done: sales > 0,
      waiting: false,
      detail: sales > 0 ? `${sales} ${sales === 1 ? "línea vendida" : "líneas vendidas"} en pedidos reales.` : "Cuando alguien pague, regístralo como pedido confirmado.",
      href: sales > 0 ? `/productos/${product.id}?pestana=ventas` : `/pedidos/nuevo?producto=${product.id}`,
      action: "Registrar la venta",
    },
  ];
  return {
    steps,
    done: steps.filter((s) => s.done).length,
    next: steps.find((s) => !s.done) ?? null,
    publishedPath: published ? publicPagePath(organization.slug, published.slug) : null,
    /** Página en borrador más reciente, para el botón «Publicar» de la cabecera. */
    draftPageId: draft?.id ?? null,
    requireApprovalToPublish: organization.requireApprovalToPublish,
  };
}

export type ProductSalesPath = Awaited<ReturnType<typeof getProductSalesPath>>;

/** Progreso resumido para el listado: qué pasos tiene hechos cada producto (sin el paso «Ficha»). */
export async function listProductSalesProgress(ctx: TenantContext, productIds: string[]) {
  assertCan(ctx, "data:read");
  const org = { organizationId: ctx.organizationId };
  const productId = { in: productIds };
  const result = new Map<string, Record<Exclude<SalesPathKey, "ficha">, boolean>>();
  if (productIds.length === 0) return result;
  const [offers, pages, sales] = await Promise.all([
    db.offer.findMany({ where: { ...org, productId, currentVersionId: { not: null }, status: { not: "ARCHIVED" } }, select: { productId: true } }),
    db.salesPage.findMany({ where: { ...org, productId, status: { not: "ARCHIVED" } }, select: { productId: true, status: true } }),
    db.orderItem.findMany({
      where: { productId, order: { ...org, dataOrigin: "REAL", status: { in: [...SOLD_STATUSES] } } },
      select: { productId: true },
      distinct: ["productId"],
    }),
  ]);
  for (const id of productIds) result.set(id, { oferta: false, pagina: false, publicada: false, venta: false });
  for (const o of offers) result.get(o.productId)!.oferta = true;
  for (const p of pages) {
    const entry = result.get(p.productId)!;
    entry.pagina = true;
    if (p.status === "PUBLISHED") entry.publicada = true;
  }
  for (const s of sales) if (s.productId) result.get(s.productId)!.venta = true;
  return result;
}
