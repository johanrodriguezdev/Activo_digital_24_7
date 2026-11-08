import type { Metadata } from "next";
import Link from "next/link";
import { FormActions, ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Card, DescriptionList, Notice, OriginBadge, PageHeader } from "@/components/ui";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { optionsOf } from "@/lib/labels";
import { allowedSalesChannels, contactName } from "@/server/modules/crm/contacts";
import { followupDrafts, getLeadInsight } from "@/server/modules/crm/qualification";
import { getLead } from "@/server/modules/crm/leads";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { addInteractionAction } from "../../contactos/actions";
import { InteractionForm, LeadStageBadge, TaskForm, TaskList, Timeline } from "../../contactos/crm-components";
import { changeLeadStageAction, createLeadTaskAction, updateLeadAction } from "../actions";
import { LeadFields } from "../lead-fields";
import { leadFormOptions } from "../options";
import { AgentPanel, type DraftTask } from "./agent-panel";

export const metadata: Metadata = { title: "Prospecto" };

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const lead = await orNotFound(getLead(tenant, id));
  const options = await leadFormOptions(tenant);
  const canWrite = can(tenant, "data:write");
  const closed = lead.stage === "WON" || lead.stage === "LOST";
  const channels = allowedSalesChannels(lead.contact, lead.contact.consents);
  const path = `/prospectos/${lead.id}`;
  const ownerName = options.members.find((m) => m.value === lead.ownerId)?.label;
  // Mensajes redactados por el agente pendientes de enviar (tareas abiertas con ejecución asociada).
  const agentTasks = lead.crmTasks.filter((t) => t.status === "OPEN" && t.agentRunId);
  const [insight, draftsByRun] = await Promise.all([
    getLeadInsight(tenant, lead.id),
    followupDrafts(tenant, agentTasks.map((t) => t.agentRunId!)),
  ]);
  const drafts: DraftTask[] = agentTasks.flatMap((t) => {
    const draft = draftsByRun.get(t.agentRunId!);
    return draft ? [{ id: t.id, dueAt: t.dueAt, draft }] : [];
  });

  return (
    <>
      <PageHeader back={{ href: "/prospectos", label: "Prospectos" }}
        title={lead.title}
        description={<>Contacto: <Link href={`/contactos/${lead.contactId}`} className="text-brand-700 hover:underline">{contactName(lead.contact)}</Link></>}
        actions={<span className="flex flex-wrap items-center gap-2">{lead.dataOrigin !== "REAL" ? <OriginBadge origin={lead.dataOrigin} /> : null}<LeadStageBadge stage={lead.stage} /></span>}
      />

      {lead.stage === "LOST" && lead.lostReason ? <div className="mb-4"><Notice tone="red" title="Perdido">{lead.lostReason}</Notice></div> : null}

      <div className="mb-6">
        <AgentPanel leadId={lead.id} stage={lead.stage} insight={insight} drafts={drafts} canWrite={canWrite} closed={closed}
          contact={{ firstName: lead.contact.firstName, phone: channels.includes("WHATSAPP") || channels.includes("CALL") ? lead.contact.phone : null, email: channels.includes("EMAIL") ? lead.contact.email : null }} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Card title="Resumen">
            <DescriptionList
              items={[
                { term: "Valor estimado", value: lead.estimatedValue ? formatMoney(lead.estimatedValue, lead.currency) : "—" },
                { term: "Producto", value: lead.product ? <Link href={`/productos/${lead.product.id}`} className="text-brand-700 hover:underline">{lead.product.name}</Link> : "—" },
                { term: "Oferta", value: lead.offer ? <Link href={`/ofertas/${lead.offer.id}`} className="text-brand-700 hover:underline">{lead.offer.name}</Link> : "—" },
                { term: "Próxima acción", value: [lead.nextAction, lead.nextActionAt ? formatDate(lead.nextActionAt) : null].filter(Boolean).join(" · ") || "—" },
                { term: "Responsable", value: ownerName ?? "Sin asignar" },
                { term: "Cerrado", value: lead.closedAt ? formatDateTime(lead.closedAt) : "—" },
              ]}
            />
          </Card>

          {canWrite ? (
            <Card title="Cambiar etapa">
              <ActionForm action={changeLeadStageAction.bind(null, lead.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SelectField name="stage" label="Nueva etapa" options={optionsOf("leadStage").filter((o) => o.value !== lead.stage)} />
                <TextField name="lostReason" label="Motivo de pérdida" hint="Obligatorio si eliges «Perdido»." />
                <TextField name="note" label="Nota (opcional)" className="sm:col-span-2" />
                <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Cambiar etapa</SubmitButton></div>
              </ActionForm>
            </Card>
          ) : null}

          <Card title="Tareas">
            <TaskList tasks={lead.crmTasks} returnPath={path} canWrite={canWrite} members={options.members} />
            {canWrite ? <div className="mt-3 border-t border-slate-100 pt-3"><TaskForm action={createLeadTaskAction.bind(null, lead.id)} members={options.members} /></div> : null}
          </Card>

          {canWrite ? (
            <Card title="Datos del prospecto">
              <ActionForm action={updateLeadAction.bind(null, lead.id)} className="flex flex-col gap-6">
                <LeadFields lead={lead} products={options.products} offers={options.offers} members={options.members} />
                <FormActions><SubmitButton>Guardar cambios</SubmitButton></FormActions>
              </ActionForm>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          {canWrite ? (
            <Card title="Registrar interacción">
              <InteractionForm action={addInteractionAction.bind(null, lead.contactId, path)} leads={[{ id: lead.id, title: lead.title }]} />
            </Card>
          ) : null}
          <Card title="Historial del prospecto">
            <Timeline interactions={lead.interactions} />
          </Card>
        </div>
      </div>
    </>
  );
}
