import type { Metadata } from "next";
import { Layers, MessagesSquare, Pencil, Sparkles } from "lucide-react";
import { ActiveTabScroller } from "@/components/active-tab-scroller";
import { Thumbnail } from "@/components/media";
import { Badge, ICON_STROKE, LinkButton, PageHeader, StockBadge, TabNav } from "@/components/ui";
import { label } from "@/lib/labels";
import { productImageSrc } from "@/lib/product-images";
import { orNotFound, param } from "@/server/pages";
import { latestSequenceSummary } from "@/server/modules/followup-sequences/service";
import { listFunnels } from "@/server/modules/funnels/service";
import { productComplementsOfferId } from "@/server/modules/offers/complementary";
import { getProductPriceHistory } from "@/server/modules/products/history";
import { listProductSales } from "@/server/modules/products/sales";
import { getProductSalesPath } from "@/server/modules/products/sales-path";
import { getProductOverview } from "@/server/modules/products/service";
import { findActiveSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { ImagesTab } from "./tabs/images";
import { PricingTab } from "./tabs/pricing";
import { SalesTab } from "./tabs/sales";
import { parseProductTab, PRODUCT_TABS, tabHref } from "./tabs/shared";
import { SummaryTab } from "./tabs/summary";
import { SupplierTab } from "./tabs/supplier";
import { VariantsTab } from "./tabs/variants";
import { DuplicateButton } from "../duplicate-button";
import { SalesPageFlowButton } from "./pagina-ia/start-button";
import { SalesPathPanel } from "./sales-path";

export const metadata: Metadata = { title: "Producto" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const query = await searchParams;
  const tab = parseProductTab(param(query, "pestana"));
  const tenant = await requireTenant();
  // `now` y todos los cálculos se hacen en el servicio, no en el render.
  const overview = await orNotFound(getProductOverview(tenant, id));
  const { product, supplierCost } = overview;
  const canWrite = can(tenant, "data:write");
  // El flujo de página con IA necesita escribir y ejecutar agentes, y un producto no archivado.
  const canStartFlow = canWrite && can(tenant, "ai:run") && product.status !== "ARCHIVED";
  const [activeFlow, path, sequence, complementsOfferId] = await Promise.all([
    canStartFlow ? findActiveSalesPageFlow(tenant, product.id) : null,
    getProductSalesPath(tenant, product.id),
    latestSequenceSummary(tenant, product.id),
    productComplementsOfferId(tenant, product.id),
  ]);
  const hasPages = path.steps.some((s) => s.key === "pagina" && s.done);

  const counts: Partial<Record<string, number>> = { imagenes: product.assets.length, variantes: product.variants.length };
  const sep = <span aria-hidden className="text-slate-300">·</span>;

  return (
    <>
      <PageHeader
        back={{ href: "/productos", label: "Productos" }}
        media={<Thumbnail src={productImageSrc(overview.primaryImage)} alt="" size="lg" />}
        title={product.name}
        meta={
          <>
            <span>{label("productType", product.type)}</span>
            {sep}
            <Badge dot tone={product.status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", product.status)}</Badge>
            <Badge tone={path.next ? "purple" : "green"}>Ruta {path.done}/{path.steps.length}</Badge>
            {product.sourcing ? <Badge>{label("productSourcing", product.sourcing)}</Badge> : null}
            {product.type === "PHYSICAL" && product.cashOnDelivery ? <Badge>Pago contra entrega</Badge> : null}
            <StockBadge alert={overview.stockAlert} />
            {supplierCost.kind === "UNCHECKED" || supplierCost.kind === "STALE" ? (
              <Badge tone="yellow">{supplierCost.kind === "UNCHECKED" ? "Coste sin comprobar" : "Coste por revisar"}</Badge>
            ) : null}
          </>
        }
        actions={
          canWrite || sequence || complementsOfferId ? (
            <>
              {/* La secuencia la ve también quien solo lee: es un borrador para copiar. */}
              {sequence ? (
                <LinkButton variant="secondary" href={`/productos/${product.id}/seguimiento`} className="max-sm:w-full">
                  <MessagesSquare className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                  Secuencia de seguimiento
                </LinkButton>
              ) : null}
              {/* Las ofertas complementarias (order bump, upsell y downsell) viven en la ficha de su oferta. */}
              {complementsOfferId ? (
                <LinkButton variant="secondary" href={`/ofertas/${complementsOfferId}#complementarias`} className="max-sm:w-full">
                  <Layers className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                  Ofertas complementarias
                </LinkButton>
              ) : null}
              {canWrite ? (
                <>
                  <LinkButton variant="secondary" href={`/productos/${product.id}/editar`}>
                    <Pencil className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                    Editar
                  </LinkButton>
                  <DuplicateButton productId={product.id} name={product.name} />
                  {activeFlow ? (
                    <SalesPageFlowButton productId={product.id} active={activeFlow} className="max-sm:order-last max-sm:w-full" buttonClassName="max-sm:w-full" />
                  ) : product.status !== "ARCHIVED" ? (
                    // Un solo lanzador: elige el tipo de embudo y, con IA, si quieres revisar la oferta.
                    <LinkButton href={`/embudos/nuevo?producto=${product.id}`} variant={hasPages ? "secondary" : "primary"} className="max-sm:order-last max-sm:w-full">
                      {canStartFlow ? <Sparkles aria-hidden className={hasPages ? "h-4 w-4 text-brand-600" : "h-4 w-4"} strokeWidth={ICON_STROKE} /> : null}
                      {canStartFlow ? "Crear embudo con IA" : "Lanzar embudo"}
                    </LinkButton>
                  ) : null}
                </>
              ) : null}
            </>
          ) : undefined
        }
        tabs={
          <ActiveTabScroller activeKey={tab}>
            <TabNav
              label="Secciones del producto"
              fade
              items={PRODUCT_TABS.map((t) => ({ href: tabHref(product.id, t.key), label: t.label, current: t.key === tab, count: counts[t.key] }))}
            />
          </ActiveTabScroller>
        }
      />

      {tab === "resumen" && product.status !== "ARCHIVED" ? <SalesPathPanel path={path} canWrite={canWrite} /> : null}
      {tab === "resumen" ? <SummaryTab overview={overview} funnels={await listFunnels(tenant, { productId: product.id })} canWrite={canWrite} /> : null}
      {tab === "precio" ? <PricingTab overview={overview} history={await getProductPriceHistory(tenant, product.id)} canWrite={canWrite} /> : null}
      {tab === "proveedor" ? <SupplierTab overview={overview} canWrite={canWrite} /> : null}
      {tab === "imagenes" ? <ImagesTab overview={overview} canWrite={canWrite} /> : null}
      {tab === "variantes" ? <VariantsTab overview={overview} editingId={param(query, "editar") ?? null} canWrite={canWrite} /> : null}
      {tab === "ventas" ? <SalesTab sales={await listProductSales(tenant, product.id, "REAL")} productId={product.id} canWrite={canWrite} /> : null}
    </>
  );
}
