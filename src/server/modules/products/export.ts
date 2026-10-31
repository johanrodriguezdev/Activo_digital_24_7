import "server-only";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { assertCan, type TenantContext } from "@/server/permissions";
import { toCsv, type CsvValue } from "@/lib/csv";
import { zonedYmd } from "@/lib/dates";
import { label } from "@/lib/labels";
import { dec } from "@/lib/money";
import { parseProductFilters, queryProductRows, type ProductFilters, type ProductListItem } from "./service";

// Exportación CSV del listado de productos (arquitectura §1.6, SEG-CSV). Mismos filtros que el
// listado, tope de 5000 filas y auditoría `product.export`. Solo lee productos: no mezcla orígenes.

export const CSV_EXPORT_LIMIT = 5000;
export const CSV_TRUNCATED_LINE = `# Exportación truncada a ${CSV_EXPORT_LIMIT} filas`;

const HEADER = [
  "id",
  "nombre",
  "tipo",
  "estado",
  "origen",
  "categoría",
  "proveedor",
  "SKU",
  "SKU proveedor",
  "moneda",
  "precio",
  "coste",
  "envío",
  "otros costes",
  "comisión %",
  "publicidad por venta",
  "margen unitario",
  "margen tras anuncios",
  "precio de equilibrio",
  "disponibilidad",
  "stock",
  "umbral de stock",
  "plazo mín. (días)",
  "plazo máx. (días)",
  "país de envío",
  "coste comprobado el",
  "enlaces del proveedor",
];

/** Importe calculado (texto con dos decimales) como número para la hoja de cálculo. */
const amount = (value: string | null): CsvValue => (value === null ? null : dec(value));

function row(p: ProductListItem, timeZone: string): CsvValue[] {
  return [
    p.id,
    p.name,
    label("productType", p.type),
    label("productStatus", p.status),
    p.sourcing ? label("productSourcing", p.sourcing) : null,
    p.category?.name ?? null,
    p.supplier?.name ?? null,
    p.sku,
    p.supplierSku,
    p.currency,
    p.price,
    p.unitCost,
    p.shippingCost,
    p.otherUnitCosts,
    p.paymentFeePct,
    p.adCostPerSale,
    amount(p.economics.unitMargin),
    amount(p.profit.marginAfterAds),
    amount(p.profit.breakEvenPrice),
    label("availability", p.availability),
    p.stockQuantity,
    p.lowStockThreshold,
    p.leadTimeMinDays,
    p.leadTimeMaxDays,
    p.shipsFromCountry,
    p.supplierCostCheckedAt ? zonedYmd(p.supplierCostCheckedAt, timeZone) : null,
    p.supplierLinks.map((l) => l.url).join(" ") || null,
  ];
}

async function organizationTimeZone(ctx: TenantContext): Promise<string> {
  const org = await db.organization.findUnique({ where: { id: ctx.organizationId }, select: { timezone: true } });
  const tz = org?.timezone ?? "UTC";
  try {
    new Intl.DateTimeFormat("es", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/**
 * CSV de los productos que cumplen los filtros. `now` lo pone el llamador (nombre del archivo).
 * La exportación es una lectura: se audita fuera de transacción porque es la única escritura.
 */
export async function exportProductsCsv(
  ctx: TenantContext,
  filters: ProductFilters,
  now: Date = new Date(),
): Promise<{ filename: string; body: string; rows: number; truncated: boolean }> {
  assertCan(ctx, "data:read");
  // Se vuelve a validar aunque el llamador ya lo haya hecho: solo pasan valores admitidos.
  const clean = parseProductFilters({ ...filters });
  const [{ items, truncated }, timeZone] = await Promise.all([queryProductRows(ctx, clean, CSV_EXPORT_LIMIT, now), organizationTimeZone(ctx)]);
  let body = toCsv(HEADER, items.map((p) => row(p, timeZone)));
  if (truncated) body += `${CSV_TRUNCATED_LINE}\r\n`;
  await audit(ctx, {
    action: "product.export",
    entityType: "Product",
    metadata: { rows: items.length, truncated, filters: { ...clean } as Record<string, string> },
  });
  return { filename: `productos-${zonedYmd(now, timeZone)}.csv`, body, rows: items.length, truncated };
}
