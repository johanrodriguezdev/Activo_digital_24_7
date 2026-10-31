import { Info, Sparkles } from "lucide-react";
import type { ProductType, SalesPageFlowStatus } from "@/generated/prisma/enums";
import { ActionForm, CheckboxField, FormActions, FormSection, RadioCardsField, SubmitButton } from "@/components/form";
import { Badge, ICON_STROKE, LinkButton, Notice } from "@/components/ui";
import { label } from "@/lib/labels";
import type { FunnelTemplate } from "@/server/modules/sales-pages/templates";
import { startSalesPageFlowAction } from "../../productos/[id]/pagina-ia/actions";

/** Lo que harán los agentes, en el orden del flujo (información estática, sin progreso). */
const AGENT_STEPS = [
  { title: "Oferta", text: "El estratega propone el ángulo de venta con los datos del producto: titular, promesa, público y objeciones." },
  { title: "Embudo", text: "El recomendador confirma el tipo elegido y explica para qué sirve cada paso." },
  { title: "Diseño", text: "El diseñador elige la estructura de cada página. El estilo visual es común a todo el embudo." },
  { title: "Redacción y revisión", text: "El copywriter escribe cada página y el revisor marca las afirmaciones sin respaldo." },
];

/**
 * Camino automático de «Lanzar embudo»: la persona elige el tipo de embudo (o deja que lo recomiende la
 * IA) y el flujo de agentes prepara la oferta, el diseño y el texto de cada página. Todo en borrador.
 */
export function AgentsLaunch({ product, templates, approvedOfferName, activeFlow, canApprove }: {
  product: { id: string; name: string; type: ProductType };
  templates: { template: FunnelTemplate; recommended: boolean }[];
  /** Oferta aprobada del producto, si la hay (el flujo la reutiliza y no pide aprobación). */
  approvedOfferName: string | null;
  activeFlow: { id: string; status: SalesPageFlowStatus } | null;
  /** Quien lanza puede aprobar: la oferta queda aprobada al lanzar, salvo que pida revisarla. */
  canApprove: boolean;
}) {
  if (activeFlow) {
    return (
      <Notice tone="yellow" title="Ya hay un flujo en curso para este producto">
        Estado: {label("salesPageFlowStatus", activeFlow.status).toLowerCase()}. No se creará otro ni se cambiará su tipo de embudo.
        <div className="mt-3 flex flex-wrap gap-2 max-sm:[&_.btn]:w-full">
          <LinkButton href={`/productos/${product.id}/pagina-ia/${activeFlow.id}`} className="no-underline!">Ver el flujo en curso</LinkButton>
        </div>
      </Notice>
    );
  }

  const tipo = label("productTypeInSentence", product.type);
  const options = [
    ...templates.map(({ template: t, recommended }) => ({
      value: t.key,
      title: t.name,
      description: t.description,
      meta: (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          {recommended
            ? <Badge tone="green">Recomendado para {label("productType", product.type).toLowerCase()}</Badge>
            : <span className="text-slate-500">No es el recomendado para un producto {tipo}</span>}
          <span className="whitespace-nowrap font-medium text-slate-600">{t.steps.length} {t.steps.length === 1 ? "página" : "páginas"}</span>
        </span>
      ),
    })),
    {
      value: "",
      title: "Que la IA recomiende el tipo",
      description: "El recomendador elige según el tipo de producto y la oferta aprobada. Verás su justificación en el progreso.",
      meta: <Badge tone="gray">La IA elige</Badge>,
    },
  ];

  return (
    <ActionForm action={startSalesPageFlowAction} className="flex flex-col gap-6">
      <input type="hidden" name="productId" value={product.id} />
      <FormSection title="Tipo de embudo" description="Define qué páginas se crean y en qué orden. Los agentes diseñan y redactan cada una." columns={1}>
        <RadioCardsField
          hideLegend
          name="funnelTemplate"
          legend="Tipo de embudo"
          defaultValue={templates[0]?.template.key}
          gridClassName="sm:grid-cols-2 sm:[&>label:last-child]:col-span-2"
          options={options}
        />
      </FormSection>
      <FormSection title="Qué harán los agentes" description="Se ejecuta en segundo plano. Puedes cerrar la pantalla y volver cuando quieras." columns={1}>
        <ol className="flex flex-col divide-y divide-slate-200/80 rounded-xl border border-slate-200 text-[13px]/5">
          {AGENT_STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-3 px-3.5 py-2.5">
              <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs/5 font-medium text-slate-600 tabular-nums">{i + 1}</span>
              <p className="min-w-0 text-slate-600"><span className="font-medium text-slate-900">{step.title}.</span> {step.text}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-1.5 text-xs/5 text-slate-500">
          <p className="flex items-start gap-1.5">
            <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
            <span>
              {approvedOfferName
                ? <>Se usará la oferta aprobada «{approvedOfferName}»: no hará falta aprobar.</>
                : canApprove
                  ? "Al lanzarlo apruebas la oferta que proponga la IA: los agentes siguen sin pausas. Puedes editarla después."
                  : "Una persona propietaria o administradora aprobará la oferta: el flujo se detendrá hasta entonces."}
            </span>
          </p>
          <p className="flex items-start gap-1.5">
            <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
            <span>Consume presupuesto de IA: como máximo 2 ejecuciones más 3 por página. El coste depende de tu proveedor y de su tarifa.</span>
          </p>
        </div>
        {canApprove && !approvedOfferName ? (
          <CheckboxField
            name="reviewOffer"
            label="Quiero revisar la oferta antes de que la IA siga"
            hint="El flujo se detendrá después de la oferta hasta que la apruebes."
          />
        ) : null}
      </FormSection>
      <FormActions hint="Todo queda en borrador. Nada se publica ni se envía.">
        <SubmitButton pendingText="Lanzando…">
          <Sparkles aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
          Lanzar con IA
        </SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
