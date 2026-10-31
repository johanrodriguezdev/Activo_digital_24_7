import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { Badge, EmptyState, LinkButton, OriginBadge, PageHeader, TabNav, Table, TableLink, Td, Th, type Tone } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label } from "@/lib/labels";
import { listConversations } from "@/server/modules/conversations/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";

export const metadata: Metadata = { title: "Conversaciones" };

const STATUS_TONE: Record<string, Tone> = { OPEN: "blue", ESCALATED: "yellow", CLOSED: "gray" };
const TABS = [
  { status: undefined, label: "Todas" },
  { status: "OPEN", label: "Abiertas" },
  { status: "ESCALATED", label: "Escaladas" },
  { status: "CLOSED", label: "Cerradas" },
];

export default async function ConversationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const status = param(await searchParams, "status");
  const conversations = await listConversations(tenant, { status });
  const canWrite = can(tenant, "data:write");

  return (
    <>
      <PageHeader icon={MessagesSquare}
        title="Conversaciones"
        description="Simulador de ventas: escribe como si fueras el cliente y revisa cómo responde el asistente con la oferta aprobada. No se conecta a ningún canal real."
        actions={canWrite ? <LinkButton href="/conversaciones/nueva">Nueva simulación</LinkButton> : null}
      />
      <div className="mb-4">
        <TabNav
          label="Estado"
          items={TABS.map((t) => ({ href: t.status ? `/conversaciones?status=${t.status}` : "/conversaciones", label: t.label, current: status === t.status }))}
        />
      </div>
      {conversations.length === 0 ? (
        <EmptyState icon={MessagesSquare}
          title={status ? "Sin conversaciones en esta pestaña" : "Aún no hay conversaciones"}
          description={status ? "Prueba con otra pestaña o empieza una simulación nueva." : "Necesitas una oferta con versión aprobada para simular una conversación."}
          action={canWrite ? <LinkButton href="/conversaciones/nueva">Empezar simulación</LinkButton> : null}
        />
      ) : (
        <Table>
          <thead>
            <tr><Th>Conversación</Th><Th hideBelow="sm">Estado</Th><Th hideBelow="md">Canal</Th><Th hideBelow="sm" className="text-right">Mensajes</Th><Th hideBelow="md">Actualizada</Th></tr>
          </thead>
          <tbody>
            {conversations.map((c) => (
              <tr key={c.id}>
                <Td>
                  <TableLink href={`/conversaciones/${c.id}`}>{c.offer?.name ?? "Sin oferta"}</TableLink>
                  <span className="mt-0.5 block text-xs/5 text-slate-500">{c.contact ? [c.contact.firstName, c.contact.lastName].filter(Boolean).join(" ") : "Cliente anónimo"}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs/5 text-slate-500 sm:hidden">
                    <Badge dot tone={STATUS_TONE[c.status]}>{label("conversationStatus", c.status)}</Badge>
                    <span className="tabular-nums">{c._count.messages} {c._count.messages === 1 ? "mensaje" : "mensajes"}</span>
                  </span>
                </Td>
                <Td hideBelow="sm"><Badge dot tone={STATUS_TONE[c.status]}>{label("conversationStatus", c.status)}</Badge></Td>
                <Td hideBelow="md"><span className="flex flex-wrap items-center gap-1">{label("channel", c.channel)}{c.dataOrigin !== "REAL" ? <OriginBadge origin={c.dataOrigin} /> : null}</span></Td>
                <Td hideBelow="sm" className="text-right tabular-nums">{c._count.messages}</Td>
                <Td hideBelow="md" className="whitespace-nowrap tabular-nums">{formatDateTime(c.updatedAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
