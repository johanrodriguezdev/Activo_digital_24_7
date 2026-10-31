import type { Metadata } from "next";
import Link from "next/link";
import type { ConsentPurpose } from "@/generated/prisma/enums";
import { FormActions, ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, LinkButton, OriginBadge, PageHeader } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { allowedSalesChannels, contactName, currentConsents, getContact, listContactOptions } from "@/server/modules/crm/contacts";
import { listMembers } from "@/server/modules/organizations/service";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { addInteractionAction, createContactTaskAction, mergeContactAction, recordConsentAction, updateContactAction } from "../actions";
import { ContactFields, InteractionForm, LeadStageBadge, TaskForm, TaskList, Timeline } from "../crm-components";

/** Iniciales para el avatar: primera letra de las dos primeras palabras. */
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
}

export const metadata: Metadata = { title: "Contacto" };

export default async function ContactDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const contact = await orNotFound(getContact(tenant, id));
  const [memberRows, contactOptions] = await Promise.all([listMembers(tenant), listContactOptions(tenant)]);
  const members = memberRows.map((m) => ({ value: m.user.id, label: m.user.name || m.user.email }));
  const canWrite = can(tenant, "data:write");
  const consents = currentConsents(contact.consents);
  const channels = allowedSalesChannels(contact, contact.consents);
  const path = `/contactos/${contact.id}`;

  return (
    <>
      <PageHeader back={{ href: "/contactos", label: "Contactos" }}
        title={contactName(contact)}
        media={
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-linear-135 from-brand-100 to-acento-100 text-sm font-semibold text-brand-700 ring-1 ring-brand-200 sm:h-14 sm:w-14 sm:text-base">
            {initials(contactName(contact))}
          </span>
        }
        description={contact.company ? `Empresa: ${contact.company.name}` : undefined}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {contact.dataOrigin !== "REAL" ? <OriginBadge origin={contact.dataOrigin} /> : null}
            {canWrite ? <LinkButton href={`/prospectos/nuevo?contacto=${contact.id}`}>Nuevo prospecto</LinkButton> : null}
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Card title="Consentimientos">
            <ul className="mb-3 flex flex-col gap-1 text-sm">
              {optionsOf("consentPurpose").map((p) => {
                const state = consents.get(p.value as ConsentPurpose);
                return (
                  <li key={p.value} className="flex items-center justify-between gap-2">
                    <span>{p.label}</span>
                    {state === undefined ? <Badge>Sin registrar</Badge> : state ? <Badge tone="green">Concedido</Badge> : <Badge tone="red">Denegado</Badge>}
                  </li>
                );
              })}
            </ul>
            <p className="mb-3 text-xs text-slate-600">
              Canales de seguimiento permitidos: {channels.length ? channels.map((c) => label("interactionType", c)).join(", ") : "ninguno (falta consentimiento de contacto comercial o el dato de contacto)"}.
            </p>
            {canWrite ? (
              <ActionForm action={recordConsentAction.bind(null, contact.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SelectField name="purpose" label="Finalidad" options={optionsOf("consentPurpose")} />
                <SelectField name="granted" label="Decisión" options={[{ value: "true", label: "Concede" }, { value: "false", label: "Deniega / revoca" }]} />
                <TextField name="source" label="Cómo se obtuvo" required placeholder="Formulario web, llamada…" />
                <div className="flex justify-end sm:col-span-3"><SubmitButton variant="secondary">Registrar</SubmitButton></div>
              </ActionForm>
            ) : null}
            {contact.consents.length ? (
              <details className="mt-3 text-xs text-slate-600">
                <summary className="cursor-pointer">Historial ({contact.consents.length})</summary>
                <ul className="mt-2 flex flex-col gap-1">
                  {contact.consents.map((c) => (
                    <li key={c.id}>
                      {formatDateTime(c.recordedAt)} · {label("consentPurpose", c.purpose)} · {c.granted ? "concedido" : "denegado"} · {c.source}
                      {c.revokedAt ? ` · sustituido ${formatDateTime(c.revokedAt)}` : ""}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Card>

          <Card title="Prospectos">
            {contact.leads.length === 0 ? (
              <p className="text-sm text-slate-500">Sin prospectos.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {contact.leads.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/prospectos/${l.id}`} className="font-medium text-brand-700 hover:underline">{l.title}</Link>
                    <span className="flex items-center gap-2">
                      {l.estimatedValue ? <span className="text-slate-600">{formatMoney(l.estimatedValue, l.currency)}</span> : null}
                      <LeadStageBadge stage={l.stage} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Tareas">
            <TaskList tasks={contact.crmTasks} returnPath={path} canWrite={canWrite} members={members} />
            {canWrite ? <div className="mt-3 border-t border-slate-100 pt-3"><TaskForm action={createContactTaskAction.bind(null, contact.id)} members={members} /></div> : null}
          </Card>

          {canWrite ? (
            <Card title="Datos del contacto">
              <ActionForm action={updateContactAction.bind(null, contact.id)} className="flex flex-col gap-6">
                <ContactFields contact={contact} companyName={contact.company?.name} members={members} />
                <FormActions><SubmitButton>Guardar cambios</SubmitButton></FormActions>
              </ActionForm>
            </Card>
          ) : null}

          {canWrite && contactOptions.length > 1 ? (
            <Card title="Fusionar duplicado">
              <p className="mb-3 text-sm text-slate-600">
                Mueve prospectos, interacciones, tareas, consentimientos, conversaciones y pedidos del duplicado a este contacto y lo elimina.
                Los datos vacíos de este contacto se completan con los del duplicado. Queda registrado en la auditoría.
              </p>
              <ActionForm action={mergeContactAction.bind(null, contact.id)} className="flex flex-wrap items-end gap-2" confirmMessage="¿Fusionar? El contacto duplicado se eliminará y no se puede deshacer.">
                <SelectField
                  name="dropId"
                  label="Contacto duplicado"
                  options={contactOptions.filter((o) => o.id !== contact.id).map((o) => ({ value: o.id, label: `${[o.firstName, o.lastName].filter(Boolean).join(" ")}${o.email ? ` · ${o.email}` : ""}` }))}
                  placeholder="Elige…"
                />
                <SubmitButton variant="secondary">Fusionar en este</SubmitButton>
              </ActionForm>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          {canWrite ? (
            <Card title="Registrar interacción">
              <InteractionForm action={addInteractionAction.bind(null, contact.id, path)} leads={contact.leads.filter((l) => l.stage !== "WON" && l.stage !== "LOST")} />
            </Card>
          ) : null}
          <Card title="Historial">
            <Timeline interactions={contact.interactions} />
          </Card>
        </div>
      </div>
    </>
  );
}
