import { FormSection, SelectField, TextField } from "@/components/form";
import type { Lead } from "@/generated/prisma/client";
import { toDateInput } from "@/lib/format";

type Option = { value: string; label: string };

/** Campos de prospecto. El contacto solo se elige al crear. */
export function LeadFields({ lead, contacts, contactId, products, offers, members }: {
  lead?: Lead;
  contacts?: Option[];
  contactId?: string;
  products: Option[];
  offers: Option[];
  members: Option[];
}) {
  return (
    <>
      <FormSection title="Oportunidad" description="Quién es y qué le interesa.">
        <TextField name="title" label="Título" defaultValue={lead?.title} required className="sm:col-span-2" placeholder="Curso de café para Ana" />
        {contacts ? (
          <SelectField name="contactId" label="Contacto" options={contacts} defaultValue={contactId ?? ""} placeholder="Elige…" required className="sm:col-span-2" />
        ) : (
          <input type="hidden" name="contactId" value={lead?.contactId} />
        )}
        <SelectField name="productId" label="Producto" options={products} defaultValue={lead?.productId ?? ""} placeholder="Ninguno" />
        <SelectField name="offerId" label="Oferta" options={offers} defaultValue={lead?.offerId ?? ""} placeholder="Ninguna" hint="Debe ser del producto elegido." />
      </FormSection>
      <FormSection title="Valor estimado" description="Una estimación propia: no cuenta como venta.">
        <TextField name="estimatedValue" label="Valor estimado" defaultValue={lead?.estimatedValue?.toString()} inputMode="decimal" />
        <TextField name="currency" label="Moneda" defaultValue={lead?.currency} placeholder="Moneda de la organización" maxLength={3} />
      </FormSection>
      <FormSection title="Seguimiento" description="Qué toca hacer, cuándo y quién se encarga.">
        <TextField name="nextAction" label="Próxima acción" defaultValue={lead?.nextAction} placeholder="Enviar propuesta" />
        <TextField name="nextActionAt" label="Fecha próxima acción" type="date" defaultValue={toDateInput(lead?.nextActionAt)} />
        <SelectField name="ownerId" label="Responsable" options={members} defaultValue={lead?.ownerId ?? ""} placeholder={lead ? "Sin asignar" : "Yo"} />
        <input type="hidden" name="dataOrigin" value={lead?.dataOrigin ?? "REAL"} />
      </FormSection>
    </>
  );
}
