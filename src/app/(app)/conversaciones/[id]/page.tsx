import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Flag, Headset, Info, type LucideIcon, MessagesSquare, UserRound } from "lucide-react";
import { ActionForm, SubmitButton, TextAreaField } from "@/components/form";
import { Badge, Card, DescriptionList, ICON_STROKE, Notice, OriginBadge, PageHeader, SimulatedBadge, type Tone } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { getConversation, MAX_CUSTOMER_MESSAGES } from "@/server/modules/conversations/service";
import { contactName } from "@/server/modules/crm/contacts";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { LeadStageBadge } from "../../contactos/crm-components";
import { sendCustomerMessageAction, sendHumanReplyAction, setConversationStatusAction } from "../actions";

export const metadata: Metadata = { title: "Conversación" };

const STATUS_TONE: Record<string, Tone> = { OPEN: "blue", ESCALATED: "yellow", CLOSED: "gray" };
const ROLE: Record<string, { label: string; icon: LucideIcon; side: "start" | "end"; bubble: string; avatar: string }> = {
  CUSTOMER: { label: "Cliente", icon: UserRound, side: "end", bubble: "bg-brand-50 ring-brand-200/70 rounded-tr-sm", avatar: "bg-brand-100 text-brand-700" },
  ASSISTANT: { label: "Asistente IA", icon: Bot, side: "start", bubble: "bg-white ring-slate-200 rounded-tl-sm", avatar: "bg-slate-100 text-slate-600" },
  HUMAN_AGENT: { label: "Persona del equipo", icon: Headset, side: "start", bubble: "bg-green-50 ring-green-200/80 rounded-tl-sm", avatar: "bg-green-100 text-green-700" },
};

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const conversation = await orNotFound(getConversation(tenant, id));
  const canWrite = can(tenant, "data:write");
  const customerCount = conversation.messages.filter((m) => m.role === "CUSTOMER").length;
  const closed = conversation.status === "CLOSED";
  const atLimit = customerCount >= MAX_CUSTOMER_MESSAGES;

  return (
    <>
      <PageHeader back={{ href: "/conversaciones", label: "Conversaciones" }}
        title={conversation.offer ? `Simulación · ${conversation.offer.name}` : "Conversación"}
        description={`${label("channel", conversation.channel)} · iniciada ${formatDateTime(conversation.createdAt)}`}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {conversation.dataOrigin !== "REAL" ? <OriginBadge origin={conversation.dataOrigin} /> : null}
            <Badge dot tone={STATUS_TONE[conversation.status]}>{label("conversationStatus", conversation.status)}</Badge>
          </span>
        }
      />

      {conversation.status === "ESCALATED" ? (
        <div className="mb-4">
          <Notice tone="yellow" title="Escalada a una persona">
            {conversation.escalationNote ?? "Requiere atención humana."} El asistente ya no responde en esta conversación.
          </Notice>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-4 xl:col-span-2">
          <Card icon={MessagesSquare} title="Mensajes" description={`${conversation.messages.length} ${conversation.messages.length === 1 ? "mensaje" : "mensajes"} · ${customerCount}/${MAX_CUSTOMER_MESSAGES} del cliente`}>
            {conversation.messages.length === 0 ? <p className="text-sm text-slate-500">Aún no hay mensajes. Escribe abajo como si fueras el cliente.</p> : null}
            <ol className="flex flex-col gap-4" aria-label="Mensajes de la conversación">
              {conversation.messages.map((m) => {
                const role = ROLE[m.role];
                if (!role) {
                  return (
                    <li key={m.id} className="mx-auto flex max-w-[90%] items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-1.5 text-xs/5 text-pretty text-slate-600 ring-1 ring-slate-200/80">
                      <Info aria-hidden className="mt-0.5 size-3.5 shrink-0 text-slate-400" strokeWidth={ICON_STROKE} />
                      <span className="whitespace-pre-wrap">{m.content}<span className="ml-1.5 text-slate-400 tabular-nums">{formatDateTime(m.createdAt)}</span></span>
                    </li>
                  );
                }
                const Icon = role.icon;
                return (
                  <li key={m.id} className={`flex max-w-[88%] items-start gap-2.5 ${role.side === "end" ? "ml-auto flex-row-reverse" : "mr-auto"}`}>
                    <span aria-hidden className={`mt-5 grid size-7 shrink-0 place-items-center rounded-full ${role.avatar}`}>
                      <Icon className="size-3.5" strokeWidth={ICON_STROKE} />
                    </span>
                    <div className={`flex min-w-0 flex-col ${role.side === "end" ? "items-end" : "items-start"}`}>
                      <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs/5 text-slate-500">
                        <span className="font-medium text-slate-700">{role.label}</span>
                        <span className="tabular-nums">{formatDateTime(m.createdAt)}</span>
                        {m.role === "ASSISTANT" ? <SimulatedBadge simulated={m.simulated} /> : null}
                        {m.agentRunId ? <Link href={`/agentes/ejecuciones/${m.agentRunId}`} className="text-brand-700 hover:underline">ver ejecución</Link> : null}
                      </p>
                      <p className={`rounded-2xl px-3.5 py-2.5 text-sm/6 text-pretty whitespace-pre-wrap text-slate-800 ring-1 ${role.bubble}`}>{m.content}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          {canWrite && !closed ? (
            <Card icon={UserRound} title="Escribir como cliente" description="Prueba cómo responde el asistente a una pregunta real de un cliente.">
              {atLimit ? (
                <Notice tone="yellow">Se alcanzó el máximo de {MAX_CUSTOMER_MESSAGES} mensajes de cliente por simulación. Empieza una nueva.</Notice>
              ) : (
                <ActionForm action={sendCustomerMessageAction.bind(null, conversation.id)} className="flex flex-col gap-3">
                  <TextAreaField name="content" label="Mensaje del cliente" rows={3} hint={`Cada respuesta del asistente consume presupuesto de IA si hay un proveedor real configurado.`} />
                  <div className="flex justify-end"><SubmitButton pendingText="Respondiendo…">Enviar</SubmitButton></div>
                </ActionForm>
              )}
            </Card>
          ) : null}

          {canWrite && !closed ? (
            <Card icon={Headset} title="Responder como persona del equipo">
              <ActionForm action={sendHumanReplyAction.bind(null, conversation.id)} className="flex flex-col gap-3">
                <TextAreaField name="content" label="Respuesta" rows={3} />
                <div className="flex justify-end"><SubmitButton variant="secondary">Responder</SubmitButton></div>
              </ActionForm>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          <Card icon={Info} title="Contexto">
            <DescriptionList
              items={[
                { term: "Oferta", value: conversation.offer ? <Link href={`/ofertas/${conversation.offer.id}`} className="text-brand-700 hover:underline">{conversation.offer.name}</Link> : "—" },
                { term: "Contacto", value: conversation.contact ? <Link href={`/contactos/${conversation.contact.id}`} className="text-brand-700 hover:underline">{contactName(conversation.contact)}</Link> : "Cliente anónimo" },
                {
                  term: "Prospecto",
                  value: conversation.lead ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <Link href={`/prospectos/${conversation.lead.id}`} className="text-brand-700 hover:underline">{conversation.lead.title}</Link>
                      <LeadStageBadge stage={conversation.lead.stage} />
                    </span>
                  ) : "—",
                },
              ]}
            />
            {conversation.lead ? <p className="mt-3 text-xs/5 text-pretty text-slate-500">Las etapas sugeridas por el asistente aparecen como mensajes del sistema; cambiar la etapa del prospecto es una decisión humana.</p> : null}
          </Card>
          {canWrite ? (
            <Card icon={Flag} title="Estado" description={`Ahora: ${label("conversationStatus", conversation.status)}.`}>
              {closed ? (
                <ActionForm action={setConversationStatusAction.bind(null, conversation.id, "OPEN")}>
                  <SubmitButton variant="secondary">Reabrir conversación</SubmitButton>
                </ActionForm>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {conversation.status === "ESCALATED" ? (
                    <ActionForm action={setConversationStatusAction.bind(null, conversation.id, "OPEN")} confirmMessage="¿Devolver la conversación al asistente? Volverá a responder automáticamente en la simulación.">
                      <SubmitButton variant="secondary">Devolver al asistente</SubmitButton>
                    </ActionForm>
                  ) : null}
                  <ActionForm action={setConversationStatusAction.bind(null, conversation.id, "CLOSED")} confirmMessage="¿Cerrar esta conversación?">
                    <SubmitButton variant="secondary" destructive>Cerrar conversación</SubmitButton>
                  </ActionForm>
                </div>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
