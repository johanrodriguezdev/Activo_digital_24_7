import type { Metadata } from "next";
import { ActionForm, FormActions, FormSection, SelectField, SubmitButton } from "@/components/form";
import { Card, EmptyState, LinkButton, Notice, PageHeader } from "@/components/ui";
import { label, optionsOf } from "@/lib/labels";
import { contactName, listContactOptions } from "@/server/modules/crm/contacts";
import { listOpenLeadOptions } from "@/server/modules/crm/leads";
import { listOfferOptions } from "@/server/modules/offers/service";
import { param } from "@/server/pages";
import { assertCan } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { startConversationAction } from "../actions";

export const metadata: Metadata = { title: "Nueva simulación" };

export default async function NewConversationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  assertCan(tenant, "data:write");
  const params = await searchParams;
  const [offers, contacts, leads] = await Promise.all([listOfferOptions(tenant), listContactOptions(tenant), listOpenLeadOptions(tenant)]);
  const approved = offers.filter((o) => o.currentVersionId);

  return (
    <>
      <PageHeader back={{ href: "/conversaciones", label: "Conversaciones" }} title="Nueva simulación de conversación" />
      <div className="mb-4">
        <Notice>
          El asistente responde solo con el precio y las condiciones de la versión aprobada de la oferta y con las preguntas frecuentes
          escritas por personas en sus páginas. Ante reembolsos, quejas, temas legales o de salud, o intención de compra, escala a una persona.
          Por defecto los datos se marcan como «{label("dataOrigin", "TEST")}».
        </Notice>
      </div>
      {approved.length === 0 ? (
        <EmptyState
          title="No hay ofertas aprobadas"
          description="Envía una oferta a aprobación y apruébala antes de simular conversaciones."
          action={<LinkButton href="/ofertas">Ir a ofertas</LinkButton>}
        />
      ) : (
        <Card>
          <ActionForm action={startConversationAction} className="flex flex-col gap-6">
            <FormSection title="Simulación" description="La oferta aprobada que conoce el asistente y el tipo de dato de la conversación.">
              <SelectField
                name="offerId"
                label="Oferta"
                required
                defaultValue={param(params, "oferta") ?? null}
                options={approved.map((o) => ({ value: o.id, label: `${o.name} · ${o.product.name}` }))}
                placeholder="Elige una oferta aprobada"
              />
              <SelectField
                name="dataOrigin"
                label="Tipo de dato"
                defaultValue="TEST"
                options={optionsOf("dataOrigin")}
                hint="Usa «Real» solo para conversaciones con clientes reales registradas a mano."
              />
            </FormSection>
            <FormSection title="Cliente (opcional)" description="Asocia la conversación a un contacto o prospecto existente.">
              <SelectField
                name="contactId"
                label="Contacto (opcional)"
                defaultValue={param(params, "contacto") ?? null}
                options={contacts.map((c) => ({ value: c.id, label: contactName(c) + (c.email ? ` · ${c.email}` : "") }))}
                placeholder="Cliente anónimo"
              />
              <SelectField
                name="leadId"
                label="Prospecto (opcional)"
                defaultValue={param(params, "prospecto") ?? null}
                options={leads.map((l) => ({ value: l.id, label: `${l.title} · ${contactName(l.contact)}` }))}
                placeholder="Sin prospecto"
                hint="Si eliges un prospecto, se usa su contacto."
              />
            </FormSection>
            <FormActions><SubmitButton>Empezar simulación</SubmitButton></FormActions>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
