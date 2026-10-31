import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, Check } from "lucide-react";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { Badge, EmptyState, LinkButton, Notice, PageHeader, TabNav } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { approvalTargets, listApprovals, requesterNames } from "@/server/modules/approvals/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { cancelApprovalAction, decideApprovalAction } from "./actions";

export const metadata: Metadata = { title: "Aprobaciones" };

const RISK_TONE = { 1: "gray", 2: "yellow", 3: "red" } as const;

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const status = param(params, "status");
  const approvals = await listApprovals(tenant, { status });
  const [targets, names] = await Promise.all([approvalTargets(tenant, approvals), requesterNames(tenant, approvals)]);
  const canDecide = can(tenant, "approvals:decide");

  return (
    <>
      <PageHeader icon={BadgeCheck}
        title="Aprobaciones"
        description="Acciones de riesgo alto (precios, condiciones comerciales, publicaciones) que requieren la decisión explícita de un propietario o administrador. Los agentes nunca aprueban."
      />
      {!canDecide ? <div className="mb-4"><Notice>Tu rol puede ver las solicitudes pero no decidirlas.</Notice></div> : null}
      <div className="mb-4">
        <TabNav
          label="Estado de las solicitudes"
          items={[
            { href: "/aprobaciones", label: "Pendientes", current: !status || status === "PENDING" },
            ...optionsOf("approvalStatus").filter((o) => o.value !== "PENDING").map((o) => ({
              href: `/aprobaciones?status=${o.value}`,
              label: o.label.endsWith("a") ? `${o.label}s` : o.label,
              current: status === o.value,
            })),
          ]}
        />
      </div>

      {approvals.length === 0 ? (
        <EmptyState icon={BadgeCheck}
          title={!status || status === "PENDING" ? "No hay nada pendiente de aprobar" : "No hay solicitudes en esta pestaña"}
          description="Cuando alguien solicite aprobar una oferta o publicar contenido aparecerá aquí." />
      ) : (
        <ul className="flex flex-col gap-4">
          {approvals.map((a) => {
            const target = targets.get(a.entityId);
            const isRequester = a.requestedByUserId === tenant.userId;
            return (
              <li key={a.id} className="surface overflow-hidden">
                {/* Qué se decide: el resumen manda; el contexto va debajo. */}
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div className="min-w-0">
                    <p className="text-[15px]/6 font-medium text-slate-900">{a.summary}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge tone={RISK_TONE[a.riskLevel as 1 | 2 | 3] ?? "gray"}>Riesgo {a.riskLevel}</Badge>
                      <Badge dot tone={a.status === "PENDING" ? "yellow" : "gray"}>{label("approvalStatus", a.status)}</Badge>
                      <span className="text-xs text-slate-500">
                        Solicitada {formatDateTime(a.createdAt)} por {(a.requestedByUserId && names.get(a.requestedByUserId)) ?? label("actorType", a.requestedByType).toLowerCase()}
                        {a.decidedAt ? ` · Decidida ${formatDateTime(a.decidedAt)}` : ""}
                      </span>
                    </div>
                    {a.decisionNote ? <p className="mt-2 text-sm text-slate-600">Nota: {a.decisionNote}</p> : null}
                  </div>
                  {target ? (
                    <LinkButton href={target.href} variant="secondary" size="sm" className="self-start sm:shrink-0">
                      {target.label}
                      <ArrowRight aria-hidden />
                    </LinkButton>
                  ) : null}
                </div>
                {a.status === "PENDING" && (canDecide || isRequester) ? (
                  <div className="border-t border-line bg-slate-50/70 px-5 py-4">
                    {canDecide ? (
                      <div className="grid gap-4 md:grid-cols-2 md:gap-6">
                        <ActionForm action={decideApprovalAction.bind(null, a.id)} className="flex items-end gap-2" confirmMessage="¿Aprobar? El cambio entrará en vigor.">
                          <input type="hidden" name="decision" value="APPROVED" />
                          <TextField name="note" label="Nota (opcional)" className="min-w-0 flex-1" />
                          <SubmitButton pendingText="Aprobando…">
                            <Check aria-hidden />
                            Aprobar
                          </SubmitButton>
                        </ActionForm>
                        <ActionForm action={decideApprovalAction.bind(null, a.id)} className="flex items-end gap-2">
                          <input type="hidden" name="decision" value="REJECTED" />
                          <TextField name="note" label="Motivo del rechazo" className="min-w-0 flex-1" />
                          <SubmitButton variant="secondary" destructive pendingText="Rechazando…">Rechazar</SubmitButton>
                        </ActionForm>
                      </div>
                    ) : null}
                    <ActionForm action={cancelApprovalAction.bind(null, a.id)} className={canDecide ? "mt-3 flex justify-end" : "flex justify-end"}>
                      <SubmitButton variant="ghost" size="sm" pendingText="Retirando…">Retirar solicitud</SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
