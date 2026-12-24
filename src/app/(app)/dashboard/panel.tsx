import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  CircleCheck,
  Flame,
  Inbox,
  MessageSquareWarning,
  Send,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { Card, cx, ICON_STROKE, LinkButton, OriginBadge, SimulatedBadge } from "@/components/ui";
import { formatMoney, formatNumber, formatUsd } from "@/lib/format";
import type { HotLeadItem, PageActivity } from "@/server/modules/dashboard/service";
import type { AiUsageSummary, FinanceSummary } from "@/server/modules/finance/summary";
import type { NotificationItem, NotificationKind } from "@/server/modules/notifications/service";

/* Piezas del panel. Todo se calcula en los servicios: aquí solo se pinta, sin hora ni cifras propias. */

export interface RouteStep {
  key: string;
  done: boolean;
  label: string;
  href: string;
}

/**
 * Ruta a la primera venta en una sola franja: recuento, barra segmentada de altura uniforme
 * (hecho en índigo, siguiente en rubí), el siguiente paso y su botón. Si la ruta está completa no se pinta.
 */
export function RouteStrip({ steps, canAct }: { steps: RouteStep[]; canAct: boolean }) {
  const next = steps.find((s) => !s.done);
  if (!next) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-labelledby="ruta-venta" className="surface flex flex-col gap-3 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <h2 id="ruta-venta" className="shrink-0 text-[13px]/5 font-medium text-slate-900">
          Ruta a tu primera venta <span className="ml-1 font-semibold text-brand-700 tabular-nums">{done} de {steps.length}</span>
        </h2>
        <ol className="flex min-w-0 flex-1 gap-1 sm:max-w-sm" aria-label="Pasos de la ruta">
          {steps.map((step, i) => {
            const current = step.key === next.key;
            return (
              <li key={step.key} className="flex-1">
                <Link href={step.href} title={step.label} aria-current={current ? "step" : undefined} className="group block py-2">
                  <span aria-hidden className={cx("block h-1.5 rounded-[2px] transition-opacity group-hover:opacity-80", step.done ? "bg-brand-600" : current ? "bg-acento-500" : "bg-slate-200")} />
                  <span className="sr-only">{i + 1}. {step.label} {step.done ? "(hecho)" : current ? "(siguiente)" : "(pendiente)"}</span>
                </Link>
              </li>
            );
          })}
        </ol>
        <p className="min-w-0 text-[13px]/5 text-slate-600">
          Siguiente: <span className="font-medium text-slate-900">{next.label}</span>
        </p>
      </div>
      {canAct ? (
        <LinkButton href={next.href} size="sm" className="self-start lg:shrink-0 lg:self-auto">
          Dar el siguiente paso
          <ArrowRight aria-hidden />
        </LinkButton>
      ) : null}
    </section>
  );
}

export interface Counter {
  href: string;
  label: string;
  value: number;
  /** true = un pendiente que conviene atender hoy (punto ámbar si es mayor que 0). */
  attention: boolean;
}

/**
 * Lo que requiere atención. Solo los contadores con valor ocupan una tarjeta; los que están a 0 se
 * resumen en una línea «Al día» con enlaces. Si todo está a 0, queda una sola línea de confirmación.
 */
export function CounterRow({ counters }: { counters: Counter[] }) {
  const active = counters.filter((c) => c.value > 0);
  // Solo los pendientes pueden estar «al día»; un recuento informativo a 0 (p. ej. prospectos abiertos) no se lista.
  const clear = counters.filter((c) => c.value === 0 && c.attention);
  if (active.length === 0) {
    return (
      <p className="surface flex items-start gap-2.5 px-4 py-3 text-sm/6 text-slate-600">
        <CircleCheck aria-hidden className="mt-1 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={ICON_STROKE} />
        <span>
          <span className="font-medium text-slate-900">Nada urgente ahora mismo.</span> Sin prospectos calientes, mensajes por enviar, aprobaciones, conversaciones escaladas ni seguimientos vencidos.
        </span>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {active.map((c) => (
          <li key={c.href + c.label}>
            <Link href={c.href} className="surface group flex h-full flex-col gap-1 px-3.5 py-3 transition-shadow hover:shadow-card-hover">
              <span className="text-2xl/7 font-semibold tracking-[-0.02em] text-slate-900 tabular-nums">{formatNumber(c.value)}</span>
              <span className="flex min-w-0 items-start gap-1.5 text-xs/4 text-slate-600 group-hover:text-slate-900">
                {c.attention ? <span aria-hidden className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /> : null}
                {c.label}
                {c.attention ? <span className="sr-only"> (requiere atención)</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {clear.length ? (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-1 text-[13px]/5 text-slate-500">
          <CircleCheck aria-hidden className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={ICON_STROKE} />
          <span>Al día:</span>
          {clear.map((c, i) => (
            <span key={c.href + c.label}>
              <Link href={c.href} className="rounded-sm underline-offset-2 hover:text-slate-900 hover:underline">{c.label.toLowerCase()}</Link>
              {i < clear.length - 1 ? "," : "."}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

const KIND_ICON: Record<NotificationKind | "hot", LucideIcon> = {
  hot: Flame,
  approval: BadgeCheck,
  flow: Sparkles,
  conversation: MessageSquareWarning,
  draft: Send,
  task: CalendarClock,
};

interface QueueRow {
  id: string;
  kind: NotificationKind | "hot";
  title: string;
  detail: string;
  href: string;
  when: string;
  urgent: boolean;
  simulated?: boolean;
}

/** Cola de trabajo: prospectos calientes primero y después los avisos (aprobaciones, borradores, escaladas…). */
export function WorkQueueCard({ hotLeads, hotLeadCount, items, total, emptyAction }: {
  hotLeads: HotLeadItem[];
  hotLeadCount: number;
  items: NotificationItem[];
  total: number;
  emptyAction: { href: string; label: string; detail: string } | null;
}) {
  const rows: QueueRow[] = [
    ...hotLeads.map((l) => ({
      id: `hot:${l.id}`,
      kind: "hot" as const,
      title: `${l.name || "Prospecto"}: caliente (${l.score}/100)`,
      detail: `${l.title} · nadie lo ha atendido desde que se clasificó`,
      href: `/prospectos/${l.id}`,
      when: `Clasificado ${l.when}`,
      urgent: true,
      simulated: l.simulated,
    })),
    ...items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, detail: n.detail, href: n.href, when: n.when, urgent: n.urgent })),
  ];
  const all = hotLeadCount + total;
  return (
    <Card
      title="Por hacer"
      description="Lo que dejaron los agentes y lo que espera una decisión tuya. Nada se envía ni se publica solo."
      actions={all > rows.length ? <span className="text-xs text-slate-500 tabular-nums">{rows.length} de {formatNumber(all)}</span> : null}
    >
      {rows.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-slate-200 px-4 py-5 sm:flex-row sm:items-center">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <Inbox className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-900">No hay nada pendiente</p>
            <p className="text-[13px]/5 text-pretty text-slate-500">
              {emptyAction ? emptyAction.detail : "Cuando entren prospectos, los agentes los clasificarán y dejarán aquí los mensajes para enviar."}
            </p>
          </div>
          {emptyAction ? <LinkButton href={emptyAction.href} variant="secondary" size="sm" className="shrink-0">{emptyAction.label}</LinkButton> : null}
        </div>
      ) : (
        <ul className="-mx-2 -my-1 flex flex-col">
          {rows.map((r) => {
            const Icon = KIND_ICON[r.kind];
            return (
              <li key={r.id}>
                <Link href={r.href} className="group flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-slate-50">
                  <span className={cx("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md", r.urgent ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600")}>
                    <Icon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-slate-900">
                      {r.title}
                      {r.simulated ? <SimulatedBadge simulated /> : null}
                    </span>
                    <span className="block truncate text-xs/5 text-slate-500">{r.detail}</span>
                  </span>
                  <span className="hidden shrink-0 pt-0.5 text-xs text-slate-500 sm:block">{r.when}</span>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-brand-600" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs/5 text-slate-500">{label}</dt>
      <dd className="text-lg/7 font-semibold tracking-[-0.01em] text-slate-900 tabular-nums [overflow-wrap:anywhere]">{value}</dd>
      {hint ? <dd className="text-xs/5 text-slate-500">{hint}</dd> : null}
    </div>
  );
}

/**
 * Ventas y actividad del mes, solo con datos reales. Las pruebas se citan aparte, en una línea propia,
 * y nunca se suman a las cifras reales.
 */
export function SalesCard({ currencies, activity, publishedPages, ai, canWrite }: {
  currencies: FinanceSummary[];
  activity: Record<"REAL" | "TEST" | "DEMO", PageActivity>;
  publishedPages: number;
  ai: AiUsageSummary;
  canWrite: boolean;
}) {
  const real = activity.REAL;
  const test = activity.TEST;
  return (
    <Card
      title="Este mes"
      actions={<OriginBadge origin="REAL" />}
    >
      <div className="flex flex-col gap-5">
        <div>
          <h3 className="mb-2 text-[13px]/5 font-medium text-slate-500">Ventas</h3>
          {currencies.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px]/5 text-slate-600">Sin pedidos reales en el mes.</p>
              {canWrite ? <LinkButton href="/pedidos/nuevo" variant="secondary" size="sm">Registrar pedido</LinkButton> : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {currencies.map((c) => (
                <dl key={c.currency} className="grid grid-cols-2 gap-3">
                  <Figure label={`Ingreso neto (${c.currency})`} value={formatMoney(c.netRevenue, c.currency)} />
                  <Figure label="Pedidos" value={formatNumber(c.orders)} hint={`Margen: ${formatMoney(c.contribution, c.currency)}`} />
                </dl>
              ))}
              <Link href="/analitica" className="inline-flex w-fit items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                Ver rentabilidad<ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            </div>
          )}
        </div>

        <div className="border-t border-slate-100 pt-4">
          <h3 className="mb-2 text-[13px]/5 font-medium text-slate-500">Páginas publicadas</h3>
          {publishedPages === 0 ? (
            <p className="text-[13px]/5 text-slate-600">Ninguna publicada: las visitas y registros aparecerán cuando publiques un embudo.</p>
          ) : (
            <>
              <dl className="grid grid-cols-3 gap-3">
                <Figure label="Visitas" value={formatNumber(real.views)} />
                <Figure label="Clics" value={formatNumber(real.clicks)} />
                <Figure label="Registros" value={formatNumber(real.leads)} />
              </dl>
              <p className="mt-1 text-xs/5 text-slate-500">
                {formatNumber(publishedPages)} página(s) publicada(s). Son eventos, no visitantes únicos.
              </p>
            </>
          )}
          {test.views + test.leads > 0 ? (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs/5 text-slate-500">
              <OriginBadge origin="TEST" />
              Aparte: {formatNumber(test.views)} visita(s) y {formatNumber(test.leads)} registro(s) de prueba.
            </p>
          ) : null}
        </div>

        {ai.calls > 0 ? (
          <div className="border-t border-slate-100 pt-4">
            <h3 className="mb-1 text-[13px]/5 font-medium text-slate-500">Uso de IA (USD)</h3>
            <p className="text-[13px]/5 text-slate-600">
              {formatNumber(ai.calls)} llamada(s){ai.simulatedCalls ? `, ${formatNumber(ai.simulatedCalls)} simulada(s)` : ""}. Coste conocido: <span className="font-medium text-slate-900 tabular-nums">{formatUsd(ai.knownCostUsd, 2)}</span>
              {ai.unknownCostCalls ? <span className="text-amber-700">; {formatNumber(ai.unknownCostCalls)} sin tarifa (coste desconocido)</span> : null}.
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
