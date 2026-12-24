import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Package, Rocket, ShoppingBag, UserPlus, type LucideIcon } from "lucide-react";
import { Card, ICON_STROKE } from "@/components/ui";
import { agentDesk, onboardingSteps, pageActivity, workQueue, workspaceOverview } from "@/server/modules/dashboard/service";
import { aiUsageSummary, financeSummary } from "@/server/modules/finance/summary";
import { listNotifications } from "@/server/modules/notifications/service";
import { periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { CounterRow, RouteStrip, SalesCard, WorkQueueCard, type Counter } from "./panel";

export const metadata: Metadata = { title: "Panel" };

const QUICK_ACTIONS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/embudos/nuevo", label: "Lanzar un producto", icon: Rocket },
  { href: "/productos/nuevo", label: "Nuevo producto", icon: Package },
  { href: "/contactos/nuevo", label: "Nuevo contacto", icon: UserPlus },
  { href: "/pedidos/nuevo", label: "Registrar pedido", icon: ShoppingBag },
];

export default async function DashboardPage() {
  const tenant = await requireTenant();
  const period = await periodFromParams(tenant, {}, { defaultToMonth: true });
  // El panel muestra solo datos reales: las pruebas y demostraciones nunca se mezclan con el negocio.
  const [summary, queue, ai, steps, overview, desk, activity, notifications] = await Promise.all([
    financeSummary(tenant, { from: period.from, to: period.to, origin: "REAL" }),
    workQueue(tenant, "REAL"),
    aiUsageSummary(tenant, { from: period.from, to: period.to }),
    onboardingSteps(tenant),
    workspaceOverview(tenant),
    agentDesk(tenant),
    pageActivity(tenant, { from: period.from, to: period.to }),
    listNotifications(tenant),
  ]);
  const canWrite = can(tenant, "data:write");
  const nextStep = steps.find((s) => !s.done);

  const counters: Counter[] = [
    { href: "/prospectos?temp=HOT&sort=hot", label: "Prospectos calientes sin atender", value: desk.hotLeadCount, attention: true },
    { href: "/prospectos/tareas", label: "Mensajes listos para enviar", value: desk.readyDrafts, attention: true },
    { href: "/aprobaciones", label: "Aprobaciones pendientes", value: queue.pendingApprovals, attention: true },
    { href: "/conversaciones?status=ESCALATED", label: "Conversaciones escaladas", value: queue.escalatedConversations, attention: true },
    { href: "/prospectos/tareas", label: "Seguimientos vencidos", value: queue.overdueTasks, attention: true },
    { href: "/prospectos", label: "Prospectos abiertos", value: queue.openLeads, attention: false },
  ];

  // Estado vacío útil: propone lo que más acerca a la primera venta según lo que ya existe.
  const emptyAction = !canWrite
    ? null
    : activity.publishedPages === 0
      ? { href: "/embudos/nuevo", label: "Lanzar un embudo", detail: "Aún no hay páginas publicadas. Lanza un embudo para empezar a captar prospectos; los agentes los clasificarán aquí." }
      : queue.openLeads === 0
        ? { href: "/embudos", label: "Ver embudos", detail: "Tus páginas están publicadas pero no hay prospectos abiertos. Comparte el enlace de tu embudo para atraer visitas." }
        : { href: "/prospectos", label: "Ver prospectos", detail: "Hay prospectos abiertos sin tareas pendientes. Revisa su etapa y registra el siguiente contacto." };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <h1 className="text-[1.625rem]/8 font-semibold tracking-[-0.025em] text-slate-900 sm:text-[1.75rem]/9">
          {overview.greeting}{overview.firstName ? `, ${overview.firstName}` : ""}
        </h1>
        <p className="text-[13px]/5 text-slate-500">
          {overview.dateLabel} · <span className="font-medium text-slate-700">{tenant.organization.name}</span>
          <span className="hidden md:inline"> · cifras del {period.fromYmd} al {period.toYmd}</span>
        </p>
      </header>

      <RouteStrip steps={steps} canAct={canWrite || nextStep?.key === "privacy"} />

      <section aria-labelledby="atencion" className="flex flex-col gap-2.5">
        <h2 id="atencion" className="text-[15px]/6 font-semibold tracking-[-0.01em] text-slate-900">Qué requiere tu atención</h2>
        <CounterRow counters={counters} />
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <WorkQueueCard hotLeads={desk.hotLeads} hotLeadCount={desk.hotLeadCount} items={notifications.items} total={notifications.total} emptyAction={emptyAction} />
        </div>
        <aside className="flex min-w-0 flex-col gap-5">
          <SalesCard currencies={summary.currencies} activity={activity.byOrigin} publishedPages={activity.publishedPages} ai={ai} canWrite={canWrite} />
          {canWrite ? (
            <Card title="Atajos">
              <ul className="-mx-2 -my-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1">
                {QUICK_ACTIONS.map((a) => (
                  <li key={a.href}>
                    <Link href={a.href} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-50">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                        <a.icon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 text-sm text-slate-900">{a.label}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-brand-600" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
