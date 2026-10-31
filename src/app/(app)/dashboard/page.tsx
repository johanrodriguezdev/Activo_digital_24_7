import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  Check,
  MessageSquareWarning,
  Package,
  Rocket,
  ShoppingBag,
  Target,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Card, cx, ICON_STROKE, LinkButton } from "@/components/ui";
import { label } from "@/lib/labels";
import { formatNumber, formatUsd } from "@/lib/format";
import { onboardingSteps, workQueue, workspaceOverview } from "@/server/modules/dashboard/service";
import { aiUsageSummary, financeSummary } from "@/server/modules/finance/summary";
import { periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { AiUsageCard, CurrencyStats, NoSalesNotice } from "../analitica/finance-view";

export const metadata: Metadata = { title: "Panel" };

const QUICK_ACTIONS: { href: string; label: string; detail: string; icon: LucideIcon }[] = [
  { href: "/embudos/nuevo", label: "Lanzar un producto", detail: "Embudo con páginas en borrador", icon: Rocket },
  { href: "/productos/nuevo", label: "Nuevo producto", detail: "Precio, costes y contenido", icon: Package },
  { href: "/contactos/nuevo", label: "Nuevo contacto", detail: "Un cliente o interesado", icon: UserPlus },
  { href: "/pedidos/nuevo", label: "Registrar pedido", detail: "Venta, pago y costes", icon: ShoppingBag },
];

export default async function DashboardPage() {
  const tenant = await requireTenant();
  const period = await periodFromParams(tenant, {}, { defaultToMonth: true });
  // El panel muestra solo datos reales: las pruebas y demostraciones nunca se mezclan con el negocio.
  const summary = await financeSummary(tenant, { from: period.from, to: period.to, origin: "REAL" });
  const [queue, ai, steps, overview] = await Promise.all([
    workQueue(tenant, summary.origin),
    aiUsageSummary(tenant, { from: period.from, to: period.to }),
    onboardingSteps(tenant),
    workspaceOverview(tenant),
  ]);
  const stepsDone = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done);
  const canWrite = can(tenant, "data:write");
  const manage = can(tenant, "settings:manage");
  const s = overview.settings;

  const pending: { href: string; label: string; value: number; warn: boolean; icon: LucideIcon; empty: string }[] = [
    { href: "/aprobaciones", label: "Aprobaciones pendientes", value: queue.pendingApprovals, warn: queue.pendingApprovals > 0, icon: BadgeCheck, empty: "Nada por decidir" },
    { href: "/conversaciones?status=ESCALATED", label: "Conversaciones escaladas", value: queue.escalatedConversations, warn: queue.escalatedConversations > 0, icon: MessageSquareWarning, empty: "Ninguna espera respuesta" },
    { href: "/prospectos/tareas", label: "Seguimientos vencidos", value: queue.overdueTasks, warn: queue.overdueTasks > 0, icon: CalendarClock, empty: "Todo al día" },
    { href: "/prospectos", label: "Prospectos abiertos", value: queue.openLeads, warn: false, icon: Target, empty: "Sin prospectos abiertos" },
  ];

  const settingsRows: { term: string; value: string; warn?: boolean }[] = [
    { term: "Moneda", value: s.currency },
    { term: "Zona horaria", value: s.timezone },
    { term: "Miembros", value: formatNumber(s.members) },
    { term: "Presupuesto de IA / mes", value: formatUsd(s.aiMonthlyBudgetUsd, 2) },
    { term: "Aprobación para publicar", value: s.requireApprovalToPublish ? "Exigida" : "No exigida" },
    { term: "Política de privacidad", value: s.hasPrivacyPolicy ? "Indicada" : "Falta", warn: !s.hasPrivacyPolicy },
  ];

  return (
    <>
      {/* Cabecera con la malla de color: saludo a la izquierda (zona clara) y la ruta a la venta en una tarjeta blanca encima. */}
      <section aria-labelledby="ruta-venta" className="bg-mesh relative mb-6 overflow-hidden rounded-2xl p-3 sm:p-4">
        <header className="px-2 pt-3 pb-5 sm:px-4 sm:pt-4 sm:pb-6">
          <div className="min-w-0">
            <h1 className="text-[2rem]/[1.1] font-light tracking-[-0.03em] text-balance text-slate-900 sm:text-[2.75rem]/[1.05]">
              {overview.greeting}{overview.firstName ? `, ${overview.firstName}` : ""}
            </h1>
            <p className="mt-2 w-fit rounded-full bg-white/70 px-3 py-1 text-[13px]/5 text-slate-700 backdrop-blur-sm">
              {overview.dateLabel} · <span className="font-medium text-slate-900">{tenant.organization.name}</span> · mes en curso ({period.fromYmd} a {period.toYmd})
            </p>
          </div>
        </header>

        <div className="overflow-hidden rounded-xl bg-white shadow-[0_2px_6px_rgb(0_55_112/0.04),0_12px_32px_rgb(0_55_112/0.12)]">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
            <div className="min-w-0">
              <h2 id="ruta-venta" className="text-xl/7 font-normal tracking-[-0.01em] text-slate-900">
                {nextStep ? "Ruta a tu primera venta" : "Ya tienes tu primera venta real"}
              </h2>
              <p className="mt-1 max-w-2xl text-sm/6 text-slate-600">
                {nextStep ? (
                  <>Llevas <span className="font-semibold text-brand-700 tabular-nums">{stepsDone} de {steps.length}</span> pasos. Siguiente: <span className="font-medium text-slate-900">{nextStep.label}</span>. {nextStep.detail}</>
                ) : (
                  <>Todos los pasos están hechos. Sigue el margen de cada venta en Rentabilidad.</>
                )}
              </p>
            </div>
            {nextStep ? (
              canWrite || nextStep.key === "privacy" ? (
                <LinkButton href={nextStep.href} className="self-start sm:shrink-0">
                  Dar el siguiente paso
                  <ArrowRight aria-hidden />
                </LinkButton>
              ) : null
            ) : (
              <LinkButton href="/analitica" variant="secondary" className="self-start sm:shrink-0">Ver rentabilidad</LinkButton>
            )}
          </div>
          <ol className="grid grid-cols-1 gap-px border-t border-line bg-line md:grid-cols-6">
            {steps.map((step, i) => {
              const current = step.key === nextStep?.key;
              return (
                <li key={step.key} className="bg-white">
                  <Link
                    href={step.href}
                    aria-current={current ? "step" : undefined}
                    className={cx("group flex h-full items-center gap-3 px-5 py-3 transition-colors md:flex-col md:items-stretch md:justify-start md:gap-3 md:px-4 md:pt-5 md:pb-4", current ? "bg-acento-100/60 hover:bg-acento-100" : "hover:bg-slate-50")}
                  >
                    {/* Peldaño: sube con cada paso sobre una línea base común (solo desde md; en móvil, marcador redondo). */}
                    <span aria-hidden className="hidden md:flex md:h-16 md:items-end">
                      <span
                        className={cx("w-full rounded-md md:h-(--h)", step.done ? "bg-linear-to-t from-brand-600 to-brand-400" : current ? "bg-linear-to-t from-acento-500 to-[#f96bee]" : "bg-slate-200")}
                        style={{ "--h": `${14 + i * 10}px` } as CSSProperties}
                      />
                    </span>
                    <span aria-hidden className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold md:hidden", step.done ? "bg-brand-600 text-white" : current ? "bg-acento-500 text-white" : "bg-slate-200 text-slate-600")}>
                      {step.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[13px]/5 font-medium text-slate-900">
                        {step.done ? <Check className="hidden h-3.5 w-3.5 shrink-0 text-brand-600 md:block" strokeWidth={2.25} aria-hidden /> : <span className={cx("hidden tabular-nums md:inline", current ? "text-acento-600" : "text-slate-500")}>{i + 1}.</span>}
                        <span className={step.done ? "text-slate-600" : undefined}>{step.label}</span>
                      </span>
                      <span className="sr-only">{step.done ? "(hecho)" : current ? "(siguiente)" : "(pendiente)"}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <div className="flex flex-col gap-6">
        <section aria-labelledby="atencion">
          <h2 id="atencion" className="mb-3 text-lg/7 font-normal tracking-[-0.01em] text-slate-900">Qué requiere tu atención</h2>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {pending.map((p) => (
              <Link key={p.href} href={p.href} className="surface group flex flex-col gap-3 p-4 transition-shadow hover:shadow-card-hover sm:p-5">
                <span className={cx("flex h-8 w-8 items-center justify-center rounded-lg", p.warn ? "bg-acento-100 text-acento-600" : "bg-brand-50 text-brand-600")}>
                  <p.icon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className={cx("block text-[2rem]/9 font-light tracking-[-0.02em] tabular-nums", p.warn ? "text-acento-600" : "text-slate-900")}>{formatNumber(p.value)}</span>
                  <span className="block text-[13px]/5 text-slate-700 group-hover:text-slate-900">{p.label}</span>
                  {p.value === 0 ? <span className="mt-0.5 block text-xs text-slate-500">{p.empty}</span> : null}
                </span>
              </Link>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
            {summary.currencies.length === 0 ? (
              <NoSalesNotice originLabel={label("dataOrigin", "REAL")} />
            ) : summary.currencies.map((c) => (
              <Card key={c.currency} title={`Ventas del mes en ${c.currency}`} actions={<LinkButton href="/analitica" variant="secondary" size="sm">Ver detalle</LinkButton>}>
                <CurrencyStats s={c} />
              </Card>
            ))}
            {ai.calls > 0 ? <AiUsageCard ai={ai} /> : null}
          </div>

          <aside className="flex flex-col gap-6">
            {canWrite ? (
              <Card title="Atajos">
                <ul className="-mx-2 -my-1 flex flex-col">
                  {QUICK_ACTIONS.map((a) => (
                    <li key={a.href}>
                      <Link href={a.href} className="group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-slate-50">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
                          <a.icon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-900">{a.label}</span>
                          <span className="block truncate text-xs text-slate-500">{a.detail}</span>
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-brand-600" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            <Card
              title="Tu espacio de trabajo"
              actions={manage ? <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Configurar<ArrowRight className="h-3 w-3" aria-hidden /></Link> : null}
            >
              <dl className="divide-y divide-slate-100 text-sm">
                {settingsRows.map((r) => (
                  <div key={r.term} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <dt className="text-slate-500">{r.term}</dt>
                    <dd className={cx("text-right font-medium", r.warn ? "text-amber-700" : "text-slate-900")}>{r.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </aside>
        </div>
      </div>
    </>
  );
}
