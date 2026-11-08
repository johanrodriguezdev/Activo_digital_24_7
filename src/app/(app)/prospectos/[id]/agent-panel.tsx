import clsx from "clsx";
import { Bot, Mail, MessageCircle, Phone, type LucideIcon } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, buttonClass, Card, ICON_STROKE, Notice, SimulatedBadge } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import type { LeadTemperature } from "@/server/modules/agents/definitions/lead-qualifier";
import type { FollowupDraft, LeadInsight } from "@/server/modules/crm/qualification";
import { changeLeadStageAction, markFollowupSentAction, qualifyLeadAction, suggestFollowupAction } from "../actions";

const TEMPERATURE_STYLE: Record<LeadTemperature, { pill: string; bar: string }> = {
  HOT: { pill: "bg-red-50 text-red-700 ring-red-200", bar: "bg-red-500" },
  WARM: { pill: "bg-amber-50 text-amber-800 ring-amber-200", bar: "bg-amber-500" },
  COLD: { pill: "bg-sky-50 text-sky-700 ring-sky-200", bar: "bg-sky-500" },
};

export function TemperatureBadge({ temperature, score }: { temperature: LeadTemperature; score?: number }) {
  const style = TEMPERATURE_STYLE[temperature];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", style.pill)}>
      <span aria-hidden className={clsx("h-1.5 w-1.5 rounded-full", style.bar)} />
      {label("leadTemperature", temperature)}
      {score !== undefined ? <span className="tabular-nums opacity-80">· {score}</span> : null}
    </span>
  );
}

export interface DraftTask {
  id: string;
  dueAt: Date | null;
  draft: FollowupDraft;
}

const CHANNEL_ICON: Record<Exclude<FollowupDraft["channel"], "NONE">, LucideIcon> = { EMAIL: Mail, WHATSAPP: MessageCircle, CALL: Phone };

/** Separa el asunto («Asunto: …» en la primera línea) del cuerpo de un email redactado. */
function splitEmail(message: string) {
  const [first, ...rest] = message.split("\n");
  const match = /^\s*asunto:\s*(.+)$/i.exec(first ?? "");
  return match ? { subject: match[1]!.trim(), body: rest.join("\n").trim() } : { subject: "", body: message };
}

function SendLink({ draft, phone, email }: { draft: FollowupDraft; phone: string | null; email: string | null }) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  const cls = buttonClass("secondary", undefined, "sm");
  const icon = (Icon: LucideIcon) => <Icon className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden />;
  if (draft.channel === "WHATSAPP" && digits) {
    return <a className={cls} href={`https://wa.me/${digits}?text=${encodeURIComponent(draft.message)}`} target="_blank" rel="noopener noreferrer">{icon(MessageCircle)}Abrir en WhatsApp</a>;
  }
  if (draft.channel === "EMAIL" && email) {
    const { subject, body } = splitEmail(draft.message);
    return <a className={cls} href={`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>{icon(Mail)}Abrir en el correo</a>;
  }
  if (draft.channel === "CALL" && digits) return <a className={cls} href={`tel:+${digits}`}>{icon(Phone)}Llamar</a>;
  return null;
}

/**
 * Tarjeta del agente comercial en la ficha del prospecto: clasificación, siguiente paso y mensajes
 * redactados listos para que una persona los envíe. El sistema nunca envía.
 */
export function AgentPanel({ leadId, stage, insight, drafts, contact, canWrite, closed }: {
  leadId: string;
  stage: string;
  insight: LeadInsight | null;
  drafts: DraftTask[];
  contact: { firstName: string; phone: string | null; email: string | null };
  canWrite: boolean;
  closed: boolean;
}) {
  const q = insight?.qualification;
  const actions = canWrite && !closed ? (
    <>
      <ActionForm action={qualifyLeadAction.bind(null, leadId)}>
        <SubmitButton variant="secondary" size="sm" pendingText="Clasificando…">{q ? "Volver a clasificar" : "Clasificar ahora"}</SubmitButton>
      </ActionForm>
      <ActionForm action={suggestFollowupAction.bind(null, leadId)}>
        <SubmitButton variant={q && q.temperature !== "COLD" && drafts.length === 0 ? "primary" : "secondary"} size="sm" pendingText="Redactando…">Redactar mensaje</SubmitButton>
      </ActionForm>
    </>
  ) : null;

  return (
    <Card title="Agente comercial" icon={Bot} actions={actions}
      description="Clasifica a este comprador y te deja el siguiente mensaje redactado. Tú revisas y envías: el sistema no envía nada.">
      {q && insight ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex shrink-0 flex-col gap-2 sm:w-44">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl/none font-semibold tracking-tight text-slate-900 tabular-nums">{q.score}</span>
                <span className="text-sm text-slate-500">/ 100</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={q.score} aria-label="Puntuación del comprador">
                <div className={clsx("h-full rounded-full", TEMPERATURE_STYLE[q.temperature].bar)} style={{ width: `${q.score}%` }} />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <TemperatureBadge temperature={q.temperature} />
                <Badge>{label("leadIntent", q.intent)}</Badge>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm/6 text-pretty text-slate-800">{q.summary}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                Clasificado el {formatDateTime(insight.at)}
                <SimulatedBadge simulated={insight.simulated} />
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 md:grid-cols-2">
            <div>
              <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">Por qué</h3>
              <ul className="mt-2 flex flex-col gap-1.5 text-sm text-slate-700">
                {q.reasons.length ? q.reasons.map((r, i) => <li key={i} className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-400" />{r}</li>) : <li className="text-slate-500">Sin señales registradas.</li>}
              </ul>
            </div>
            <div className="flex flex-col gap-3">
              <div>
                <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">Siguiente paso</h3>
                <p className="mt-2 text-sm font-medium text-slate-900">{q.nextAction}</p>
                <p className="text-xs text-slate-500">{q.nextActionInDays === 0 ? "Hoy" : `En ${q.nextActionInDays} ${q.nextActionInDays === 1 ? "día" : "días"}`}</p>
              </div>
              {q.missingInfo.length ? (
                <div>
                  <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">Falta saber</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">{q.missingInfo.map((m, i) => <Badge key={i} tone="yellow">{m}</Badge>)}</div>
                </div>
              ) : null}
              {canWrite && !closed && q.suggestedStage && q.suggestedStage !== stage ? (
                <ActionForm action={changeLeadStageAction.bind(null, leadId)} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="stage" value={q.suggestedStage} />
                  <input type="hidden" name="note" value="Etapa sugerida por el agente comercial y confirmada por una persona." />
                  <span className="text-sm text-slate-600">Sugiere pasar a <strong className="font-medium text-slate-900">{label("leadStage", q.suggestedStage)}</strong>.</span>
                  <SubmitButton variant="secondary" size="sm" pendingText="…">Mover</SubmitButton>
                </ActionForm>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <p className="text-sm text-pretty text-slate-600">
          Aún no está clasificado. {closed ? "El prospecto está cerrado." : <>Pulsa «Clasificar ahora», o programa el <strong className="font-medium">Agente comercial</strong> en Tareas para que clasifique a cada comprador nuevo y le deje el mensaje redactado.</>}
        </p>
      )}

      {drafts.length ? (
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4">
          <h3 className="text-xs font-medium tracking-wide text-slate-500 uppercase">Mensajes listos para enviar</h3>
          {drafts.map(({ id, dueAt, draft }) => {
            if (draft.channel === "NONE") {
              return <Notice key={id} tone="yellow" title="Sin canal con consentimiento">{draft.rationale}</Notice>;
            }
            const Icon = CHANNEL_ICON[draft.channel];
            return (
              <article key={id} className="rounded-lg border border-slate-200 bg-slate-50/60">
                <header className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800"><Icon className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden />{label("interactionType", draft.channel)} a {contact.firstName}</span>
                  {dueAt ? <span>· para el {formatDate(dueAt)}</span> : null}
                  <SimulatedBadge simulated={draft.simulated} />
                </header>
                <p className="px-4 pt-2 text-sm/6 whitespace-pre-wrap text-slate-900">{draft.message}</p>
                <p className="px-4 pt-1 text-xs text-pretty text-slate-500">{draft.rationale}</p>
                {canWrite ? (
                  <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
                    <CopyButton text={draft.message} />
                    <SendLink draft={draft} phone={contact.phone} email={contact.email} />
                    <ActionForm action={markFollowupSentAction.bind(null, leadId, id)} className="ml-auto">
                      <SubmitButton size="sm" pendingText="Guardando…">Ya lo envié</SubmitButton>
                    </ActionForm>
                  </div>
                ) : <div className="pb-3" />}
              </article>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}
