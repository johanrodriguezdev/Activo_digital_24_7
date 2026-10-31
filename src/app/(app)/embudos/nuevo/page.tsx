import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, CheckboxField, FormActions, FormSection, RadioCardsField, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, Card, EmptyState, LinkButton, PageHeader, TabNav } from "@/components/ui";
import { label, optionsOf } from "@/lib/labels";
import { utmSlug } from "@/server/modules/campaigns/service";
import { findFlowOfferState, listOfferOptions } from "@/server/modules/offers/service";
import { listProductOptions } from "@/server/modules/products/service";
import { findActiveSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { funnelTemplatesFor, pageTemplate } from "@/server/modules/sales-pages/templates";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createFunnelAction } from "../actions";
import { AgentsLaunch } from "./agents-launch";

export const metadata: Metadata = { title: "Nuevo embudo" };

export default async function NewFunnelPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const query = await searchParams;
  const [products, offers] = await Promise.all([listProductOptions(tenant), listOfferOptions(tenant)]);
  const product = products.find((p) => p.id === param(query, "producto"));
  const canRunAi = can(tenant, "ai:run");
  // Los agentes necesitan escribir y ejecutar IA; sin esos permisos solo existe el camino manual (y `?modo` se ignora).
  const canAgents = can(tenant, "data:write") && canRunAi;

  if (products.length === 0) {
    return (
      <>
        <PageHeader back={{ href: "/embudos", label: "Embudos" }} title="Nuevo embudo" />
        <EmptyState title="Primero registra un producto" action={<LinkButton href="/productos/nuevo">Crear producto</LinkButton>} />
      </>
    );
  }

  if (!product) {
    return (
      <>
        <PageHeader back={{ href: "/embudos", label: "Embudos" }}
          title="Nuevo embudo"
          description="Paso 1 de 2: elige el producto que quieres lanzar. Te recomendaremos las plantillas que mejor encajan con su tipo."
        />
        <Card>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => (
              <li key={p.id}>
                <Link href={`/embudos/nuevo?producto=${p.id}`} className="block rounded-xl border border-slate-200 p-4 text-sm shadow-xs transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                  <span className="block font-medium text-slate-900">{p.name}</span>
                  <span className="text-slate-600">{label("productType", p.type)} · {p.price.toString()} {p.currency}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </>
    );
  }

  const productOffers = offers.filter((o) => o.productId === product.id);
  const approved = productOffers.find((o) => o.currentVersionId);
  const templates = funnelTemplatesFor(product.type);
  const base = utmSlug(product.name).slice(0, 40) || "embudo";
  const mode = canAgents && param(query, "modo") !== "manual" ? "ia" : "manual";
  const agentsHref = `/embudos/nuevo?producto=${product.id}`;
  const header = {
    back: { href: "/embudos", label: "Embudos" },
    title: `Lanzar «${product.name}»`,
    actions: <Link href="/embudos/nuevo" className="text-sm text-brand-700 hover:underline">Cambiar de producto</Link>,
    tabs: canAgents ? (
      <TabNav label="Cómo crear el embudo" fade items={[
        { href: agentsHref, label: "Crear con agentes de IA (recomendado)", current: mode === "ia" },
        { href: `${agentsHref}&modo=manual`, label: "Crear páginas para completar a mano", current: mode === "manual" },
      ]} />
    ) : null,
  };

  if (mode === "ia") {
    // La oferta que reutilizará el flujo (la misma búsqueda que su paso «Oferta»).
    const [activeFlow, offerState] = await Promise.all([findActiveSalesPageFlow(tenant, product.id), findFlowOfferState(tenant, product.id)]);
    return (
      <>
        <PageHeader {...header}
          description="Paso 2 de 2. Elige el tipo de embudo y los agentes preparan la oferta, el diseño y el texto de cada página. Todo queda en borrador para que lo revises y publiques."
        />
        <Card>
          <AgentsLaunch
            product={product}
            templates={templates}
            approvedOfferName={offerState?.offer.currentVersionId ? offerState.offer.name : null}
            activeFlow={activeFlow}
            canApprove={can(tenant, "approvals:decide")}
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader {...header}
        description="Paso 2 de 2. Se crean todas las páginas del embudo en borrador, ordenadas como sus pasos. Nada se publica ni se envía hasta que lo revises y solicites la publicación."
      />
      <Card>
        <ActionForm action={createFunnelAction} className="flex flex-col gap-6">
          <input type="hidden" name="productId" value={product.id} />
          <FormSection title="Plantilla" description="Los pasos y las páginas que se crearán, en orden." columns={1}>
            <RadioCardsField
              hideLegend
              name="template"
              legend="Plantilla"
              className="sm:col-span-2"
              defaultValue={templates[0]?.template.key}
              options={templates.map(({ template: t, recommended }) => ({
                value: t.key,
                title: <>{t.name} {recommended ? <Badge tone="green">Recomendada para {label("productType", product.type).toLowerCase()}</Badge> : null}</>,
                description: t.description,
                meta: t.steps.map((s) => `${s.title} (${label("salesPageKind", pageTemplate(s.template).kind)}, /${base}-${s.slugSuffix})`).join(" → "),
              }))}
            />
          </FormSection>
          <FormSection title="Datos del embudo" description="Nombre, direcciones de las páginas y a dónde llevan los botones de compra.">
            <TextField name="name" label="Nombre del embudo" required defaultValue={product.name} />
            <TextField name="slugBase" label="Base de las direcciones" required defaultValue={base} hint="Cada página será base-sufijo. Minúsculas, números y guiones." />
            <SelectField
              name="offerId"
              label="Oferta"
              options={productOffers.map((o) => ({ value: o.id, label: `${o.name}${o.currentVersionId ? "" : " (sin aprobar)"}` }))}
              defaultValue={approved?.id ?? ""}
              placeholder="Ninguna por ahora"
              hint={productOffers.length ? "La página de venta necesita una oferta aprobada para publicarse." : <>Este producto no tiene ofertas. <Link href="/ofertas/nueva" className="text-brand-700 hover:underline">Crea una</Link> si el embudo incluye venta.</>}
            />
            <TextField
              name="checkoutUrl"
              label="Enlace de pago o de pedido (opcional)"
              type="url"
              placeholder="https://…"
              hint="Los botones de compra de la página de venta llevarán aquí: tu pasarela de pago, tienda o un enlace https de WhatsApp. Puedes cambiarlo después."
            />
            <TextAreaField name="description" label="Descripción interna (opcional)" rows={2} className="sm:col-span-2" />
          </FormSection>

          <FormSection title="Campaña (opcional)" description="Crea una campaña en borrador con enlaces UTM hacia el primer paso. No se publican anuncios ni se gasta presupuesto.">
            <SelectField name="campaignChannel" label="Canal" options={optionsOf("campaignChannel")} placeholder="Sin campaña" />
            <TextField name="campaignAudience" label="Audiencia" placeholder="Si lo dejas vacío, se usa la de la oferta o el producto" />
          </FormSection>

          {canRunAi ? (
            <FormSection title="Redacción con IA (opcional)" description="Se ejecuta en segundo plano y consume presupuesto de IA por cada página." columns={1}>
              <CheckboxField
                name="copywrite"
                label="Redactar todas las páginas con IA al crearlas"
                hint={<>Nunca cambia enlaces ni publica; las páginas de venta sin oferta aprobada se omiten. Para que los agentes creen también la oferta y el diseño, usa <Link href={agentsHref} className="text-brand-700 hover:underline">Crear con agentes de IA</Link>.</>}
              />
              <TextField name="tone" label="Tono (opcional)" placeholder="cercano, directo…" />
            </FormSection>
          ) : null}

          <FormActions hint="Todo se crea en borrador."><SubmitButton pendingText="Creando…">Crear embudo</SubmitButton></FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
