import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown, Compass, Download, LayoutGrid, Package, Rows3, SlidersHorizontal } from "lucide-react";
import clsx from "clsx";
import { Thumbnail } from "@/components/media";
import {
  Badge,
  buttonClass,
  EmptyState,
  ICON_STROKE,
  LinkButton,
  Notice,
  PageHeader,
  ResultCount,
  SegmentedNav,
  StockBadge,
  Table,
  TableLink,
  Td,
  Th,
} from "@/components/ui";
import { formatMoney, formatPercent } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { productImageSrc } from "@/lib/product-images";
import {
  countActiveFilters,
  countStockAlerts,
  listCategories,
  listProducts,
  LOW_STOCK_FILTER,
  parseProductFilters,
  PRODUCT_LIST_LIMIT,
  type ProductFilters,
  type ProductListItem,
} from "@/server/modules/products/service";
import { listProductSalesProgress, productSheetMissing, SALES_PATH_LABELS } from "@/server/modules/products/sales-path";
import { listSupplierOptions } from "@/server/modules/suppliers/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { DuplicateIconButton } from "./duplicate-button";
import { SalesPathMeter, type PathMap } from "./[id]/sales-path";
import { ProductGrid } from "./product-grid";

export const metadata: Metadata = { title: "Productos" };

type View = "tabla" | "cuadricula";

/** Nombre de cada filtro en la URL (los mismos que lee `parseProductFilters`). */
const URL_KEYS: Record<Exclude<keyof ProductFilters, "orden">, string> = {
  q: "q",
  type: "type",
  status: "status",
  categoryId: "categoria",
  supplierId: "proveedor",
  sourcing: "origen",
  availability: "disponibilidad",
};

/** Consulta con los filtros válidos (y opcionalmente la vista), sin parámetros vacíos. */
function filterQuery(filters: ProductFilters, view?: View): string {
  const search = new URLSearchParams();
  for (const [key, urlKey] of Object.entries(URL_KEYS) as [keyof typeof URL_KEYS, string][]) {
    const value = filters[key];
    if (value) search.set(urlKey, value);
  }
  if (filters.orden) search.set("orden", filters.orden);
  if (view === "cuadricula") search.set("vista", view);
  const text = search.toString();
  return text ? `?${text}` : "";
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const view: View = param(params, "vista") === "cuadricula" ? "cuadricula" : "tabla";
  const filters = parseProductFilters({
    q: param(params, "q"),
    type: param(params, "type"),
    status: param(params, "status"),
    categoria: param(params, "categoria"),
    proveedor: param(params, "proveedor"),
    origen: param(params, "origen"),
    disponibilidad: param(params, "disponibilidad"),
    orden: param(params, "orden"),
  });
  const filtered = countActiveFilters(filters) > 0;
  const secondary = [filters.categoryId, filters.supplierId, filters.sourcing, filters.availability, filters.type, filters.status].filter(Boolean).length;
  const lowStockFilter = filters.availability === LOW_STOCK_FILTER;

  const [products, stockAlerts, categories, suppliers] = await Promise.all([
    listProducts(tenant, filters),
    countStockAlerts(tenant),
    listCategories(tenant),
    listSupplierOptions(tenant),
  ]);
  const progress = await listProductSalesProgress(tenant, products.map((p) => p.id));
  const paths: PathMap = new Map(
    products.map((p) => {
      const done = progress.get(p.id);
      const steps = [
        { label: SALES_PATH_LABELS.ficha, done: productSheetMissing(p).length === 0 },
        { label: SALES_PATH_LABELS.oferta, done: Boolean(done?.oferta) },
        { label: SALES_PATH_LABELS.pagina, done: Boolean(done?.pagina) },
        { label: SALES_PATH_LABELS.publicada, done: Boolean(done?.publicada) },
        { label: SALES_PATH_LABELS.venta, done: Boolean(done?.venta) },
      ];
      return [p.id, steps];
    }),
  );
  const canWrite = can(tenant, "data:write");
  const clearHref = `/productos${view === "cuadricula" ? "?vista=cuadricula" : ""}`;

  return (
    <>
      <PageHeader
        icon={Package}
        title="Productos"
        description="Catálogo con costes, proveedor y rentabilidad por unidad. El margen unitario no incluye publicidad ni costes fijos."
        actions={
          <>
            <LinkButton variant="secondary" href="/productos/descubrir">
              <Compass className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
              Descubrir
            </LinkButton>
            {canWrite ? <LinkButton href="/productos/nuevo">Nuevo producto</LinkButton> : null}
          </>
        }
      />

      {stockAlerts > 0 && !lowStockFilter ? (
        <div className="mb-4">
          <Notice tone="yellow">
            <span className="font-medium tabular-nums">{stockAlerts}</span>{" "}
            {stockAlerts === 1 ? "producto con stock bajo o agotado." : "productos con stock bajo o agotado."}{" "}
            <Link href={`/productos?disponibilidad=${LOW_STOCK_FILTER}${view === "cuadricula" ? "&vista=cuadricula" : ""}`}>Ver solo esos</Link>
          </Notice>
        </div>
      ) : null}

      <form className="filter-panel" role="search">
        {view === "cuadricula" ? <input type="hidden" name="vista" value="cuadricula" /> : null}
        <input
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder="Buscar por nombre o SKU"
          aria-label="Buscar por nombre o SKU"
          maxLength={100}
          className="field-control"
        />
        <select name="orden" defaultValue={filters.orden ?? "reciente"} aria-label="Ordenar" className="field-control">
          {optionsOf("productSort").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button className="btn btn-secondary">Filtrar</button>
        <details open={secondary > 0} className="group/more">
          <summary>
            <SlidersHorizontal aria-hidden strokeWidth={ICON_STROKE} />
            Más filtros
            {secondary > 0 ? (
              <span className="rounded-full bg-brand-50 px-1.5 text-xs/5 font-semibold text-brand-700 tabular-nums ring-1 ring-brand-200 ring-inset">
                {secondary}
                <span className="sr-only"> activos</span>
              </span>
            ) : null}
            <ChevronDown aria-hidden strokeWidth={ICON_STROKE} className="transition-transform group-open/more:rotate-180" />
          </summary>
          <div>
            <select name="categoria" defaultValue={filters.categoryId ?? ""} aria-label="Categoría" className="field-control">
              <option value="">Todas las categorías</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select name="proveedor" defaultValue={filters.supplierId ?? ""} aria-label="Proveedor" className="field-control">
              <option value="">Todos los proveedores</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select name="origen" defaultValue={filters.sourcing ?? ""} aria-label="Origen" className="field-control">
              <option value="">Todos los orígenes</option>
              {optionsOf("productSourcing").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select name="disponibilidad" defaultValue={filters.availability ?? ""} aria-label="Disponibilidad" className="field-control">
              <option value="">Toda la disponibilidad</option>
              {optionsOf("availability").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              {optionsOf("stockFilter").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select name="type" defaultValue={filters.type ?? ""} aria-label="Tipo" className="field-control">
              <option value="">Todos los tipos</option>
              {optionsOf("productType").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
              <option value="">Todos menos archivados</option>
              {optionsOf("productStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        </details>
      </form>

      {products.length > 0 || filtered ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 [&>p]:mb-0">
          <ResultCount count={products.length} noun={["producto", "productos"]} filtered={filtered} clearHref={clearHref} limit={PRODUCT_LIST_LIMIT} />
          <div className="flex items-center gap-2">
            <a
              href={`/productos/exportar${filterQuery(filters)}`}
              download
              className={buttonClass("secondary", "max-sm:w-10 max-sm:px-0", "sm")}
              title="Exporta los productos que cumplen los filtros actuales"
            >
              <Download className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
              <span className="max-sm:sr-only">Exportar CSV</span>
            </a>
            <SegmentedNav
              label="Vista del listado"
              items={[
                { href: `/productos${filterQuery(filters, "tabla")}`, label: "Tabla", icon: Rows3, current: view === "tabla" },
                { href: `/productos${filterQuery(filters, "cuadricula")}`, label: "Cuadrícula", icon: LayoutGrid, current: view === "cuadricula" },
              ]}
            />
          </div>
        </div>
      ) : null}

      {products.length === 0 && filtered ? (
        <EmptyState
          icon={Package}
          title="Sin resultados"
          description="Ningún producto coincide con la búsqueda o los filtros."
          action={<LinkButton href={clearHref} variant="secondary">Limpiar filtros</LinkButton>}
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No hay productos"
          description="Registra tu primer producto con su coste y precio para poder crear ofertas y medir la rentabilidad."
          action={canWrite ? <LinkButton href="/productos/nuevo">Crear producto</LinkButton> : null}
        />
      ) : view === "cuadricula" ? (
        <ProductGrid products={products} paths={paths} canWrite={canWrite} />
      ) : (
        <ProductTable products={products} paths={paths} canWrite={canWrite} />
      )}
    </>
  );
}

function StatusBadge({ status }: { status: ProductListItem["status"] }) {
  return <Badge dot tone={status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", status)}</Badge>;
}

/** Tabla del listado (diseño §5.1). */
function ProductTable({ products, paths, canWrite }: { products: ProductListItem[]; paths: PathMap; canWrite: boolean }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Producto</Th>
          <Th hideBelow="md">Ruta a la venta</Th>
          <Th hideBelow="lg">Origen</Th>
          <Th hideBelow="lg">Proveedor</Th>
          <Th hideBelow="sm">Estado</Th>
          <Th hideBelow="md" className="text-right">Precio</Th>
          <Th className="text-right">Margen unitario</Th>
          <Th hideBelow="md" className="text-right">Stock</Th>
          {canWrite ? <Th className="w-12"><span className="sr-only">Acciones</span></Th> : null}
        </tr>
      </thead>
      <tbody>
        {products.map((product) => {
          const { economics } = product;
          const loss = economics.sellsAtLoss;
          return (
            <tr key={product.id}>
              <Td className="min-w-56">
                <div className="flex items-start gap-3">
                  <Thumbnail src={productImageSrc(product.primaryImage)} alt="" size="sm" />
                  <div className="min-w-0">
                    <TableLink href={`/productos/${product.id}`}>{product.name}</TableLink>
                    <span className="mt-0.5 block text-xs/5 text-slate-500">
                      {[label("productType", product.type), product.category?.name].filter(Boolean).join(" · ")}
                    </span>
                    {/* En móvil la columna Estado se oculta: el estado y el stock se muestran bajo el nombre. */}
                    <span className="mt-1 flex flex-wrap gap-1 sm:hidden">
                      <StatusBadge status={product.status} />
                      <StockBadge alert={product.stockAlert} />
                    </span>
                  </div>
                </div>
              </Td>
              <Td hideBelow="md"><SalesPathMeter steps={paths.get(product.id) ?? []} /></Td>
              <Td hideBelow="lg">{product.sourcing ? <Badge>{label("productSourcing", product.sourcing)}</Badge> : "—"}</Td>
              <Td hideBelow="lg">
                {product.supplier ? (
                  <Link href={`/proveedores/${product.supplier.id}`} className="text-slate-700 hover:text-brand-700 hover:underline">
                    {product.supplier.name}
                  </Link>
                ) : (
                  "—"
                )}
              </Td>
              <Td hideBelow="sm"><StatusBadge status={product.status} /></Td>
              <Td hideBelow="md" className="text-right tabular-nums">{formatMoney(product.price, product.currency)}</Td>
              <Td className="text-right tabular-nums">
                <span className={clsx(loss && "text-red-700")}>{formatMoney(economics.unitMargin, product.currency)}</span>
                <span className={clsx("mt-0.5 block text-xs/5", loss ? "text-red-700" : "text-slate-500")}>
                  {formatPercent(economics.marginRatio)}{loss ? " (pérdida)" : ""}
                </span>
              </Td>
              <Td hideBelow="md" className="text-right tabular-nums">
                <span className="block">{product.stockQuantity ?? "—"}</span>
                <StockBadge alert={product.stockAlert} />
              </Td>
              {canWrite ? (
                <Td className="text-right">
                  <DuplicateIconButton productId={product.id} name={product.name} />
                </Td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
