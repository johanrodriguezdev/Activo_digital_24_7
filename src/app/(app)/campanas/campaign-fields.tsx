import { FormSection, SelectField, TextAreaField, TextField } from "@/components/form";
import { Badge, type Tone } from "@/components/ui";
import { toDateInput } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";

type Option = { value: string; label: string };

export interface CampaignDefaults {
  name?: string;
  objective?: string;
  audience?: string;
  channel?: string;
  budget?: string | null;
  currency?: string;
  startAt?: Date | null;
  endAt?: Date | null;
  productId?: string | null;
  offerId?: string | null;
  salesPageId?: string | null;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export function CampaignFields({ products, offers, pages, defaults = {}, orgCurrency }: { products: Option[]; offers: Option[]; pages: Option[]; defaults?: CampaignDefaults; orgCurrency: string }) {
  return (
    <>
      <FormSection title="Campaña" description="Qué quieres conseguir y con quién.">
        <TextField name="name" label="Nombre" defaultValue={defaults.name} maxLength={200} required />
        <SelectField name="channel" label="Canal" defaultValue={defaults.channel ?? null} placeholder="Elige…" options={optionsOf("campaignChannel")} />
        <TextAreaField name="objective" label="Objetivo" defaultValue={defaults.objective} required hint="Ej.: conseguir 20 ventas del curso en noviembre." />
        <TextAreaField name="audience" label="Audiencia" defaultValue={defaults.audience} required />
      </FormSection>
      <FormSection title="Qué promociona" description="La oferta aprobada permite generar textos con IA." columns={3}>
        <SelectField name="offerId" label="Oferta" defaultValue={defaults.offerId ?? null} placeholder="Ninguna" options={offers} hint="Necesaria para generar textos con IA (versión aprobada)." />
        <SelectField name="productId" label="Producto" defaultValue={defaults.productId ?? null} placeholder="El de la oferta" options={products} />
        <SelectField name="salesPageId" label="Página de destino" defaultValue={defaults.salesPageId ?? null} placeholder="Ninguna" options={pages} />
      </FormSection>
      <FormSection title="Presupuesto y fechas" description="Solo informativo: la aplicación no gasta dinero. El gasto real se registra en Gastos.">
        <TextField name="budget" label="Presupuesto previsto" inputMode="decimal" defaultValue={defaults.budget ?? undefined} />
        <TextField name="currency" label="Moneda" defaultValue={defaults.currency} placeholder={orgCurrency} maxLength={3} />
        <TextField name="startAt" label="Inicio" type="date" defaultValue={defaults.startAt ? toDateInput(defaults.startAt) : undefined} />
        <TextField name="endAt" label="Fin" type="date" defaultValue={defaults.endAt ? toDateInput(defaults.endAt) : undefined} />
      </FormSection>
      <FormSection title="Seguimiento UTM" description="Etiquetas de los enlaces para atribuir visitas y ventas. Vacías: se rellenan solas." columns={3}>
        <TextField name="utmSource" label="utm_source" defaultValue={defaults.utmSource} placeholder="Según el canal" />
        <TextField name="utmMedium" label="utm_medium" defaultValue={defaults.utmMedium} placeholder="Según el canal" />
        <TextField name="utmCampaign" label="utm_campaign" defaultValue={defaults.utmCampaign} placeholder="Del nombre" />
      </FormSection>
    </>
  );
}

const CAMPAIGN_TONE: Record<string, Tone> = { DRAFT: "gray", ACTIVE: "green", PAUSED: "yellow", COMPLETED: "blue", ARCHIVED: "gray" };
const CONTENT_TONE: Record<string, Tone> = { DRAFT: "gray", APPROVED: "green", ARCHIVED: "gray" };

export function CampaignStatusBadge({ status }: { status: string }) {
  return <Badge tone={CAMPAIGN_TONE[status]}>{label("campaignStatus", status)}</Badge>;
}

export function ContentStatusBadge({ status }: { status: string }) {
  return <Badge tone={CONTENT_TONE[status]}>{label("contentStatus", status)}</Badge>;
}
