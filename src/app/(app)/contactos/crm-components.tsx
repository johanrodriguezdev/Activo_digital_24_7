import Link from "next/link";
import type { ActionState } from "@/server/actions";
import { ActionForm, FormSection, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { Badge, EmptyState, type Tone } from "@/components/ui";
import type { Contact, CrmTask, Interaction, LeadStage } from "@/generated/prisma/client";
import { formatDate, formatDateTime } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { setTaskStatusAction } from "../prospectos/actions";

type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;
export type MemberOption = { value: string; label: string };

const STAGE_TONE: Record<LeadStage, Tone> = {
  NEW: "gray", CONTACTED: "blue", QUALIFIED: "blue", PROPOSAL: "purple", NEGOTIATION: "yellow", WON: "green", LOST: "red",
};

/** Fecha ya pasada (próximas acciones y tareas vencidas). */
export function isOverdue(date: Date | null | undefined): boolean {
  return date != null && date.getTime() < Date.now();
}

export function LeadStageBadge({ stage }: { stage: LeadStage }) {
  return <Badge tone={STAGE_TONE[stage]}>{label("leadStage", stage)}</Badge>;
}

/** Campos de alta/edición de contacto. */
export function ContactFields({ contact, companyName, members }: { contact?: Contact; companyName?: string | null; members: MemberOption[] }) {
  return (
    <>
      <FormSection title="Datos de contacto" description="Cómo se llama y cómo localizarlo.">
        <TextField name="firstName" label="Nombre" defaultValue={contact?.firstName} required autoComplete="off" />
        <TextField name="lastName" label="Apellidos" defaultValue={contact?.lastName} autoComplete="off" />
        <TextField name="email" label="Email" type="email" inputMode="email" defaultValue={contact?.email} placeholder="nombre@empresa.com" autoComplete="off" />
        <TextField name="phone" label="Teléfono" type="tel" inputMode="tel" defaultValue={contact?.phone} hint="Con indicativo si es internacional (ej. +57 300 123 4567)." autoComplete="off" />
        <TextField name="companyName" label="Empresa" defaultValue={companyName} hint="Se crea si no existe." className="sm:col-span-2" />
      </FormSection>
      <FormSection title="Origen y responsable" description="De dónde llegó y quién lo atiende.">
        <SelectField name="source" label="Origen" options={optionsOf("contactSource")} defaultValue={contact?.source ?? "MANUAL"} />
        <TextField name="sourceDetail" label="Detalle del origen" defaultValue={contact?.sourceDetail} placeholder="Formulario de la página X, referido por…" />
        <SelectField name="ownerId" label="Responsable" options={members} defaultValue={contact?.ownerId ?? ""} placeholder="Sin asignar" />
        <input type="hidden" name="dataOrigin" value={contact?.dataOrigin ?? "REAL"} />
      </FormSection>
      <FormSection title="Notas" description="Contexto útil para quien retome la conversación." columns={1}>
        <TextAreaField name="notes" label="Notas" defaultValue={contact?.notes} rows={3} />
      </FormSection>
    </>
  );
}

export function InteractionForm({ action, leads }: { action: FormAction; leads?: { id: string; title: string }[] }) {
  const types = optionsOf("interactionType").filter((o) => o.value !== "STAGE_CHANGE" && o.value !== "SYSTEM");
  return (
    <ActionForm action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <SelectField name="type" label="Tipo" options={types} defaultValue="NOTE" />
      <SelectField name="direction" label="Dirección" options={optionsOf("interactionDirection")} defaultValue="OUTBOUND" />
      {leads?.length ? <SelectField name="leadId" label="Prospecto" options={leads.map((l) => ({ value: l.id, label: l.title }))} placeholder="Ninguno" /> : null}
      <TextField name="occurredAt" label="Fecha" type="datetime-local" hint="Vacío: ahora." />
      <TextAreaField name="summary" label="Resumen" rows={3} className="sm:col-span-2" required placeholder="Qué se habló y qué se acordó." />
      <div className="flex justify-end sm:col-span-2"><SubmitButton variant="secondary">Registrar interacción</SubmitButton></div>
    </ActionForm>
  );
}

export function Timeline({ interactions }: { interactions: Interaction[] }) {
  if (interactions.length === 0) return <p className="text-sm text-slate-500">Sin interacciones registradas.</p>;
  return (
    <ol className="flex flex-col gap-3">
      {interactions.map((i) => (
        <li key={i.id} className="border-l-2 border-slate-200 pl-3">
          <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{formatDateTime(i.occurredAt)}</span>
            <Badge tone={i.type === "STAGE_CHANGE" || i.type === "SYSTEM" ? "gray" : "blue"}>{label("interactionType", i.type)}</Badge>
            {i.direction !== "INTERNAL" ? <span>{label("interactionDirection", i.direction)}</span> : null}
            {i.createdByType === "AGENT" ? <Badge tone="purple">Agente</Badge> : null}
            {i.agentRunId ? <Link href={`/agentes/ejecuciones/${i.agentRunId}`} className="text-brand-700 hover:underline">ejecución</Link> : null}
          </p>
          <p className="whitespace-pre-line text-sm text-slate-800">{i.summary}</p>
        </li>
      ))}
    </ol>
  );
}

export function TaskForm({ action, members }: { action: FormAction; members: MemberOption[] }) {
  return (
    <ActionForm action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <TextField name="title" label="Tarea" required className="sm:col-span-3" placeholder="Llamar para resolver dudas del precio" />
      <TextField name="dueAt" label="Vence" type="date" />
      <SelectField name="assigneeId" label="Asignada a" options={members} placeholder="Yo" />
      <div className="flex items-end sm:justify-end"><SubmitButton variant="secondary" className="w-full sm:w-auto">Crear tarea</SubmitButton></div>
    </ActionForm>
  );
}

type TaskRow = CrmTask & { contact?: { id: string; firstName: string; lastName: string | null } | null; lead?: { id: string; title: string } | null };

export function TaskList({ tasks, returnPath, canWrite, showLinks = false, members = [] }: { tasks: TaskRow[]; returnPath: string; canWrite: boolean; showLinks?: boolean; members?: MemberOption[] }) {
  if (tasks.length === 0) return <EmptyState title="Sin tareas" />;
  const memberName = new Map(members.map((m) => [m.value, m.label]));
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const overdue = t.status === "OPEN" && isOverdue(t.dueAt);
        return (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className={t.status === "OPEN" ? "text-sm text-slate-900" : "text-sm text-slate-500 line-through"}>{t.title}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {t.dueAt ? <span className={overdue ? "font-medium text-red-700" : undefined}>Vence {formatDate(t.dueAt)}{overdue ? " (vencida)" : ""}</span> : <span>Sin fecha</span>}
                {t.status !== "OPEN" ? <Badge>{label("taskStatus", t.status)}</Badge> : null}
                {t.assigneeId && memberName.get(t.assigneeId) ? <span>· {memberName.get(t.assigneeId)}</span> : null}
                {t.createdByType === "AGENT" ? <Badge tone="purple">Sugerida por IA</Badge> : null}
                {t.agentRunId ? <Link href={`/agentes/ejecuciones/${t.agentRunId}`} className="text-brand-700 hover:underline">ver mensaje propuesto</Link> : null}
                {showLinks && t.lead ? <Link href={`/prospectos/${t.lead.id}`} className="text-brand-700 hover:underline">{t.lead.title}</Link> : null}
                {showLinks && !t.lead && t.contact ? <Link href={`/contactos/${t.contact.id}`} className="text-brand-700 hover:underline">{[t.contact.firstName, t.contact.lastName].filter(Boolean).join(" ")}</Link> : null}
              </p>
            </div>
            {canWrite ? (
              <span className="flex gap-1">
                {t.status === "OPEN" ? (
                  <>
                    <ActionForm action={setTaskStatusAction.bind(null, t.id, "DONE", returnPath)}><SubmitButton variant="secondary" pendingText="…">Hecha</SubmitButton></ActionForm>
                    <ActionForm action={setTaskStatusAction.bind(null, t.id, "CANCELLED", returnPath)}><SubmitButton variant="secondary" pendingText="…">Cancelar</SubmitButton></ActionForm>
                  </>
                ) : (
                  <ActionForm action={setTaskStatusAction.bind(null, t.id, "OPEN", returnPath)}><SubmitButton variant="secondary" pendingText="…">Reabrir</SubmitButton></ActionForm>
                )}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

