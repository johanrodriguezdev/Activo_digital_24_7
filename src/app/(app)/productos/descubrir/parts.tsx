import Link from "next/link";
import clsx from "clsx";
import { Calculator, CircleAlert, CircleHelp, Sparkles } from "lucide-react";
import { Badge, ICON_STROKE } from "@/components/ui";
import { formatDateTime, formatMoney, formatPercent } from "@/lib/format";
import { AUTH_HEADER_LABEL, VERDICT_LABEL, VERDICT_TITLE, VERDICT_TONE, type VerdictKey } from "./labels";

// Piezas de presentación de Descubrir (componentes de servidor). Colocadas en la ruta para no ampliar
// ui.tsx ni form.tsx (diseño §4).

export function VerdictBadge({ verdict }: { verdict: string | null }) {
  const key: VerdictKey = verdict === "GANADOR" || verdict === "PROMETEDOR" || verdict === "DESCARTAR" ? verdict : "NONE";
  return (
    <Badge dot tone={VERDICT_TONE[key]} title={VERDICT_TITLE[key]}>
      {VERDICT_LABEL[key]}
    </Badge>
  );
}

/** «desconocido» bien visible: icono + palabra + motivo (D-3). Nunca «$ 0» ni un hueco. */
export function UnknownValue({ reason, align, fixHref }: { reason?: string; align?: "end"; fixHref?: string }) {
  return (
    <span className={clsx("inline-flex flex-wrap items-center gap-x-2 gap-y-0.5", align === "end" && "justify-end")}>
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500" title={reason}>
        <CircleHelp aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
        <span className="italic">desconocido</span>
        {reason ? <span className="sr-only">: {reason}</span> : null}
      </span>
      {fixHref ? (
        <Link href={fixHref} className="text-[13px] font-medium text-brand-700 hover:underline">
          Indicar
        </Link>
      ) : null}
    </span>
  );
}

/** Importe o «desconocido». Nunca llama a `formatMoney` con null (D-1). */
export function MoneyValue({ value, currency = "COP", reason, align }: { value: string | null; currency?: string; reason?: string; align?: "end" }) {
  if (value === null) return <UnknownValue reason={reason} align={align} />;
  return <span className="tabular-nums">{formatMoney(value, currency)}</span>;
}

/** Margen estimado: importe y % del precio; en rojo con icono y «(pérdida)» si es negativo. */
export function MarginValue({
  margin,
  currency = "COP",
  reason,
  align,
  compact,
}: {
  margin: { unitMargin: string | null; marginRatio: number | null; negative: boolean };
  currency?: string;
  reason?: string;
  align?: "end";
  compact?: boolean;
}) {
  if (margin.unitMargin === null) return <UnknownValue reason={reason} align={align} />;
  return (
    <span className={clsx("inline-flex flex-col", align === "end" && "items-end")}>
      <span className={clsx("inline-flex items-center gap-1 font-semibold tabular-nums", margin.negative ? "text-red-700" : "text-slate-900")}>
        {margin.negative ? <CircleAlert aria-hidden className="h-3.5 w-3.5 text-red-600" strokeWidth={ICON_STROKE} /> : null}
        {formatMoney(margin.unitMargin, currency)}
        {margin.negative ? <span className="font-normal">(pérdida)</span> : null}
      </span>
      {!compact && margin.marginRatio !== null ? <span className="text-xs/5 text-slate-500 tabular-nums">{formatPercent(margin.marginRatio)} del precio</span> : null}
    </span>
  );
}

export function CandidateOriginBadge({ dataOrigin }: { dataOrigin: string }) {
  if (dataOrigin !== "TEST") return null;
  return (
    <Badge tone="yellow" title="Dato del catálogo simulado (TEST). No es un producto real de Dropi.">
      Simulado
    </Badge>
  );
}

export function SourceTag({ source }: { source: "codigo" | "modelo" | "mixto" }) {
  const code = source === "codigo";
  const Icon = code ? Calculator : Sparkles;
  return (
    <span
      className={clsx(
        "inline-flex w-fit items-center gap-1 rounded-md px-1.5 text-[11px]/4 font-medium ring-1 ring-inset",
        code ? "bg-slate-100 text-slate-700 ring-slate-200" : "bg-violet-50 text-violet-700 ring-violet-200",
      )}
    >
      <Icon aria-hidden className="h-3 w-3" strokeWidth={ICON_STROKE} />
      {code ? "Código" : source === "modelo" ? "IA" : "IA + código"}
    </span>
  );
}

export function AssumptionTag() {
  return (
    <span
      title="Valor que fijó tu organización en Ajustes. No es un dato de Dropi."
      className="inline-flex items-center rounded-md border border-dashed border-amber-300 bg-amber-50/70 px-1.5 text-[11px]/4 font-medium text-amber-800"
    >
      Supuesto
    </span>
  );
}

export function ScoreMeter({ points, max, unknown }: { points: number; max: number; unknown?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      {unknown ? <UnknownValue /> : null}
      <span className="text-sm/5 font-semibold text-slate-900 tabular-nums">
        {points}
        <span className="font-normal text-slate-500"> / {max}</span>
        <span className="sr-only"> puntos</span>
      </span>
      {unknown ? (
        <span aria-hidden className="h-1.5 w-16 rounded-full border border-dashed border-slate-300 sm:w-24" />
      ) : (
        <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:w-24">
          <span className="block h-full rounded-full bg-brand-600" style={{ width: `${max > 0 ? Math.round((points / max) * 100) : 0}%` }} />
        </span>
      )}
    </div>
  );
}

export interface ConnectionView {
  connected: boolean;
  tokenLast4: string | null;
  authHeader: "INTEGRATION_KEY" | "BEARER";
  status: string | null;
  lastCheckedAt: Date | null;
  lastError: string | null;
  encryptionReady: boolean;
}

/** Estado compacto de la conexión: siempre texto + punto, nunca solo color (§4.7). */
export function ConnectionChip({ connection, showHeader }: { connection: ConnectionView; showHeader?: boolean }) {
  const last4 = connection.tokenLast4 ? (
    <>
      {" · "}
      <span aria-hidden>····</span>
      <span className="font-mono tabular-nums" aria-hidden>{connection.tokenLast4}</span>
      <span className="sr-only">token terminado en {connection.tokenLast4.split("").join(" ")}</span>
    </>
  ) : null;
  let badge;
  let secondary: string | null = null;
  if (!connection.encryptionReady && !connection.connected) {
    badge = <Badge dot tone="red">Cifrado sin configurar</Badge>;
  } else if (!connection.connected) {
    badge = <Badge dot tone="gray">Sin conectar</Badge>;
  } else if (connection.status === "ERROR") {
    badge = <Badge dot tone="red">Error de conexión{last4}</Badge>;
    secondary = `${connection.lastError ?? "desconocido"} · ${formatDateTime(connection.lastCheckedAt)}`;
  } else {
    badge = <Badge dot tone="green">Conectado{last4}</Badge>;
    secondary = connection.lastCheckedAt ? `Probado el ${formatDateTime(connection.lastCheckedAt)}` : "Sin probar todavía";
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {badge}
      {secondary ? <span className="text-xs/5 text-slate-500">{secondary}</span> : null}
      {showHeader && connection.connected ? <span className="text-xs/5 text-slate-500">Cabecera: {AUTH_HEADER_LABEL[connection.authHeader]}</span> : null}
    </span>
  );
}
