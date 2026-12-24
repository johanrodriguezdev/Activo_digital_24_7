import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  Calculator,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Database,
  Images,
  Info,
  ListChecks,
  PackagePlus,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/form";
import { ImagePlaceholder, Thumbnail } from "@/components/media";
import { Badge, Card, DescriptionList, EmptyState, ICON_STROKE, LinkButton, Notice, PageHeader, SimulatedBadge } from "@/components/ui";
import { formatDate, formatDateTime, formatMoney, formatPercent } from "@/lib/format";
import { findActiveSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { getCandidate, type CandidateDetail } from "@/server/modules/catalog/service";
import { HIGH_RISK_KINDS, RISK_PENALTY, type Criterion, type Risk } from "@/server/modules/catalog/scoring";
import { orNotFound } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { discardCandidateAction, scoutCandidatesAction } from "../actions";
import { ImportForm } from "../import-form";
import { CRITERION_LABEL, MISSING_TEXT, RISK_LABEL, RULE_TEXT, SEVERITY_LABEL, SEVERITY_TONE, importCardDescription, marginUnknownReason, sourceLabel, UNKNOWN_REASON } from "../labels";
import { AssumptionTag, CandidateOriginBadge, MarginValue, MoneyValue, ScoreMeter, SourceTag, UnknownValue, VerdictBadge } from "../parts";

export const metadata: Metadata = { title: "Candidato" };

const SETTINGS_ASSUMPTIONS = "/productos/descubrir/ajustes#supuestos";

export default async function CandidatePage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const detail = await orNotFound(getCandidate(tenant, id));
  const c = detail.candidate;
  const canWrite = can(tenant, "data:write");
  const canAi = can(tenant, "ai:run");
  const canSettings = can(tenant, "settings:manage");
  const open = c.status === "NEW" || c.status === "ANALYZED";
  const activeFlow = detail.importedProduct ? await findActiveSalesPageFlow(tenant, detail.importedProduct.id) : null;
  const simulatedAnalysis = detail.breakdown?.simulated ?? false;
  const sourceName = sourceLabel(c.source);

  const actions = (
    <>
      {open && canAi ? (
        <ActionForm action={scoutCandidatesAction}>
          <SubmitButton variant={c.status === "NEW" ? "primary" : "secondary"} name="intent" value={`analizar:${c.id}`} pendingText="Encolando…">
            <Sparkles className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            {c.status === "NEW" ? "Analizar con IA" : "Volver a analizar"}
          </SubmitButton>
        </ActionForm>
      ) : null}
      {open && canWrite ? (
        <ActionForm action={discardCandidateAction.bind(null, c.id)} confirmLabel="Descartar">
          <SubmitButton variant="secondary" destructive pendingText="Descartando…" confirm={`«${c.name}» dejará de aparecer en Por revisar. No se puede deshacer.`}>
            <X className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            Descartar
          </SubmitButton>
        </ActionForm>
      ) : null}
      {c.status === "ANALYZED" && canWrite ? (
        <LinkButton href="#importar" variant={c.verdict === "DESCARTAR" ? "secondary" : "primary"}>
          <PackagePlus className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
          Importar como producto
        </LinkButton>
      ) : null}
      {c.status === "IMPORTED" && detail.importedProduct ? <LinkButton href={`/productos/${detail.importedProduct.id}`}>Ver producto</LinkButton> : null}
    </>
  );

  return (
    <>
      <PageHeader
        back={{ href: "/productos/descubrir", label: "Descubrir" }}
        title={c.name}
        media={<Thumbnail src={c.imageUrls[0] ?? null} alt="" size="lg" />}
        meta={
          <>
            <VerdictBadge verdict={c.verdict} />
            <span className="font-semibold text-slate-900 tabular-nums">{c.score === null ? "Sin analizar" : `${c.score}/100`}</span>
            <CandidateOriginBadge dataOrigin={c.dataOrigin} />
            <SimulatedBadge simulated={simulatedAnalysis} />
            {c.status === "DISCARDED" ? <Badge dot tone="gray">Descartado</Badge> : null}
            {c.status === "IMPORTED" ? <Badge dot tone="green">Importado</Badge> : null}
            <span aria-hidden className="text-slate-300">·</span>
            <span>Sincronizado el {formatDate(c.syncedAt)}</span>
          </>
        }
        actions={<div className="flex w-full flex-wrap gap-2 max-sm:[&>*]:w-full max-sm:[&_.btn]:w-full">{actions}</div>}
      />

      <StatusNotices detail={detail} activeFlowId={activeFlow?.id ?? null} />

      <section aria-label="Cifras del candidato" className="surface mb-6">
        <dl className="grid grid-cols-2 lg:grid-cols-[1.25fr_repeat(4,minmax(0,1fr))]">
          <Figure label="Puntuación" className="col-span-2 border-b border-line lg:col-span-1 lg:border-r lg:border-b-0" note={<VerdictBadge verdict={c.verdict} />}>
            {c.score === null ? <UnknownValue reason={UNKNOWN_REASON.notAnalyzed} /> : <span className="text-[28px]/9 font-semibold tabular-nums">{c.score} <span className="text-base font-normal text-slate-500">/ 100</span></span>}
          </Figure>
          <Figure
            label="Margen estimado"
            className="border-r border-b border-line lg:border-b-0"
            note={detail.margin.unitMargin === null ? `Faltan: ${detail.margin.missing.join(", ")}` : <span className="inline-flex items-center gap-1.5">Con supuestos <AssumptionTag /></span>}
          >
            <MarginValue margin={detail.margin} currency={c.currency} reason={marginUnknownReason(detail.margin.missing)} compact />
            {detail.margin.marginRatio !== null ? <span className="block text-xs/5 font-normal text-slate-500 tabular-nums">{formatPercent(detail.margin.marginRatio)} del precio</span> : null}
          </Figure>
          <Figure label="Costo del proveedor" className="border-b border-line lg:border-r lg:border-b-0" note={sourceName}>
            <MoneyValue value={c.supplierCost} currency={c.currency} reason={UNKNOWN_REASON.catalog} />
          </Figure>
          <Figure label="Precio sugerido" className="border-r border-line" note={sourceName}>
            <MoneyValue value={c.suggestedPrice} currency={c.currency} reason={UNKNOWN_REASON.catalog} />
          </Figure>
          <Figure label="Stock" note={c.stock === 0 ? "Sin stock" : sourceName}>
            {c.stock === null ? <UnknownValue reason={UNKNOWN_REASON.catalog} /> : <span className={clsx("tabular-nums", c.stock === 0 && "text-red-700")}>{c.stock}</span>}
          </Figure>
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <BreakdownCard detail={detail} canAi={canAi} />
          <MarginCard detail={detail} canSettings={canSettings} />
          <RisksCard detail={detail} />
          {detail.breakdown ? (
            <Card title="Resumen de la IA" icon={Sparkles} actions={<SimulatedBadge simulated={simulatedAnalysis} />}>
              <p className="max-w-prose text-sm/6 text-pretty whitespace-pre-line text-slate-700">
                <span className="sr-only">Texto de la IA: </span>
                {detail.breakdown.summary || "desconocido"}
              </p>
              <p className="mt-3 text-xs/5 text-slate-500">
                {simulatedAnalysis
                  ? "Análisis hecho con la IA simulada (heurística por palabras clave). No sirve como evidencia."
                  : "Texto generado por IA. Revísalo: no incluye ventas, tendencias ni métricas verificadas."}
              </p>
            </Card>
          ) : null}
          <Card title="Descripción del proveedor">
            <p className="max-w-prose text-sm/6 text-pretty whitespace-pre-line text-slate-700">{c.description ?? "Sin descripción"}</p>
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {open && canWrite ? (
            <section id="importar" className="scroll-mt-6">
              <Card title="Importar como producto" icon={PackagePlus} description={importCardDescription(c.source)}>
                <ImportForm detail={detail} />
              </Card>
            </section>
          ) : null}
          <MissingCard detail={detail} canSettings={canSettings} />
          <Card title="Imágenes" icon={Images}>
            {c.imageUrls.length === 0 ? (
              <div className="aspect-square overflow-hidden rounded-lg"><ImagePlaceholder size="fill" /></div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {c.imageUrls.slice(0, 10).map((url, i) => (
                  <div key={url} className={clsx("aspect-square overflow-hidden rounded-lg", i === 0 && "col-span-3")}>
                    <Thumbnail src={url} alt={`${c.name}, imagen ${i + 1} de ${c.imageUrls.length}`} size="fill" />
                  </div>
                ))}
              </div>
            )}
            {c.imageUrls.length > 10 ? <p className="mt-2 text-xs/5 text-slate-500">Se importarán las 10 primeras.</p> : null}
          </Card>
          <Card title="Datos del catálogo" icon={Database}>
            <DescriptionList
              columns={1}
              items={[
                { term: "Fuente", value: c.source === "simulado" ? "Catálogo simulado (TEST)" : "Dropi" },
                { term: "Id externo", value: <span className="font-mono text-[13px]">{c.externalId}</span> },
                { term: "Categoría", value: c.category ?? <UnknownValue reason={UNKNOWN_REASON.catalog} /> },
                { term: "Proveedor o bodega", value: c.supplierName ?? <UnknownValue reason={UNKNOWN_REASON.catalog} /> },
                { term: "Moneda", value: c.currency },
                { term: "Sincronizado", value: formatDateTime(c.syncedAt) },
                { term: "Analizado", value: c.analyzedAt ? formatDateTime(c.analyzedAt) : "Sin analizar" },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  );
}

function Figure({ label, note, className, children }: { label: string; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={clsx("min-w-0 p-4", className)}>
      <dt className="text-xs/5 font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 text-xl/7 font-medium text-slate-900">{children}</dd>
      {note ? <dd className="mt-1 text-xs/5 text-slate-500">{note}</dd> : null}
    </div>
  );
}

function StatusNotices({ detail, activeFlowId }: { detail: CandidateDetail; activeFlowId: string | null }) {
  const c = detail.candidate;
  const product = detail.importedProduct;
  const notices: ReactNode[] = [];
  if (c.status === "IMPORTED" && !c.importedProductId) {
    notices.push(<Notice key="gone" tone="yellow">Se importó, pero el producto ya no existe. Este candidato no se puede volver a importar.</Notice>);
  } else if (c.status === "IMPORTED" && detail.importInfo?.auto) {
    notices.push(
      <Notice key="auto" tone="blue" title="Importado automáticamente">
        Lo importó la tarea de análisis en modo dueño único (regla {detail.importInfo.rule ?? "sole-owner:v1"}), porque era Ganador con {detail.importInfo.score ?? "desconocido"} puntos y el mínimo era{" "}
        {detail.importInfo.minScore ?? "desconocido"}. Sigue en borrador: revísalo antes de crear la oferta.{" "}
        {product ? <Link href={`/productos/${product.id}`}>Ver producto</Link> : null}
        {activeFlowId ? <> Se lanzó «Crear embudo con IA»: <Link href={`/productos/${product!.id}/pagina-ia/${activeFlowId}`}>ver el flujo</Link>.</> : null}
      </Notice>,
    );
  } else if (c.status === "IMPORTED") {
    notices.push(
      <Notice key="manual" tone="green" title="Importado como producto">
        Se creó el producto en borrador{detail.importInfo ? ` el ${formatDate(detail.importInfo.at)}` : ""}. {product ? <Link href={`/productos/${product.id}`}>Ver producto</Link> : null}
      </Notice>,
    );
  }
  if (c.status === "DISCARDED") notices.push(<Notice key="discarded" tone="blue">Descartado el {formatDate(c.discardedAt)}. No se volverá a analizar ni importar.</Notice>);
  if (detail.assumptionsChanged && (c.status === "ANALYZED" || c.status === "NEW")) {
    notices.push(
      <Notice key="changed" tone="yellow">
        Los supuestos cambiaron desde el análisis. La puntuación usa los del {formatDate(c.analyzedAt)}; el margen de abajo usa los vigentes. Vuelve a analizar para actualizarla.
      </Notice>,
    );
  }
  if (notices.length === 0) return null;
  return <div className="mb-6 flex flex-col gap-3">{notices}</div>;
}

function CriterionRow({ criterion }: { criterion: Criterion }) {
  const ai = criterion.source !== "codigo";
  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-1 py-3 sm:grid-cols-[10rem_auto_minmax(0,1fr)] sm:items-start">
      <div className="flex flex-col gap-1">
        <span className="text-sm/5 font-medium text-slate-900">{CRITERION_LABEL[criterion.key]}</span>
        <SourceTag source={criterion.source} />
      </div>
      <ScoreMeter points={criterion.points} max={criterion.max} unknown={criterion.unknown} />
      <p className="text-[13px]/5 text-pretty text-slate-600">
        {ai && criterion.key !== "riesgos" ? <><span className="sr-only">Texto de la IA: </span>“{criterion.justification}”</> : criterion.justification}
      </p>
    </li>
  );
}

function BreakdownCard({ detail, canAi }: { detail: CandidateDetail; canAi: boolean }) {
  const b = detail.breakdown;
  const c = detail.candidate;
  return (
    <Card
      title="Desglose de la puntuación"
      icon={ListChecks}
      description="El código calcula el margen, el stock, la demanda, el total y la clasificación. La IA solo valora el encaje PAS, la demostración visual y los riesgos."
    >
      {detail.breakdownInvalid ? (
        <Notice tone="yellow">No se pudo leer el desglose guardado: la puntuación es «desconocido». Vuelve a analizar.</Notice>
      ) : !b ? (
        <EmptyState
          bare
          icon={Sparkles}
          title="Sin analizar"
          description="Pulsa «Analizar con IA» para puntuar este candidato."
          action={
            canAi && (c.status === "NEW" || c.status === "ANALYZED") ? (
              <ActionForm action={scoutCandidatesAction}>
                <SubmitButton variant="secondary" name="intent" value={`analizar:${c.id}`} pendingText="Encolando…">Analizar con IA</SubmitButton>
              </ActionForm>
            ) : null
          }
        />
      ) : (
        <>
          <p className="mb-2 text-xs/5 font-medium text-slate-500">Calculado por el código</p>
          <ul aria-label="Criterios calculados por el código" className="divide-y divide-slate-200/80">
            {b.criteria.filter((k) => k.source === "codigo").map((k) => <CriterionRow key={k.key} criterion={k as Criterion} />)}
          </ul>
          <p className="mt-4 mb-2 text-xs/5 font-medium text-slate-500">Valorado por la IA</p>
          {b.pasProblem ? <p className="mb-1 text-[13px]/5 text-slate-600">Problema: “{b.pasProblem}”</p> : null}
          <ul aria-label="Criterios valorados por la IA" className="divide-y divide-slate-200/80">
            {b.criteria.filter((k) => k.source !== "codigo").map((k) => <CriterionRow key={k.key} criterion={k as Criterion} />)}
          </ul>
          <div className="mt-1 flex flex-wrap items-center gap-3 border-t-2 border-slate-200 pt-3">
            <span className="text-sm/5 font-semibold text-slate-900">Total</span>
            <span className="text-xl/7 font-semibold text-slate-900 tabular-nums">{b.total} <span className="text-sm font-normal text-slate-500">/ 100</span></span>
            <VerdictBadge verdict={b.verdict} />
          </div>
          <p className="mt-1 text-xs/5 text-slate-500">{RULE_TEXT[b.rule as keyof typeof RULE_TEXT] ?? "desconocido"}</p>
        </>
      )}
    </Card>
  );
}

function MarginCard({ detail, canSettings }: { detail: CandidateDetail; canSettings: boolean }) {
  const c = detail.candidate;
  const a = detail.assumptions;
  const fix = canSettings ? SETTINGS_ASSUMPTIONS : undefined;
  const row = (labelText: string, tag: ReactNode, value: ReactNode) => (
    <div className="flex justify-between gap-4 py-2 text-sm/6">
      <dt className="flex flex-wrap items-center gap-2 text-slate-700">{labelText} {tag}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
  const dropiTag = <span className="text-xs/5 text-slate-500">{sourceLabel(c.source)}</span>;
  return (
    <Card title="Margen estimado" icon={Calculator} description="Estimación con supuestos: no es un resultado.">
      <dl>
        {row("Precio sugerido", dropiTag, <MoneyValue value={c.suggestedPrice} currency={c.currency} reason={UNKNOWN_REASON.catalog} align="end" />)}
        {row("− Costo del proveedor", dropiTag, <MoneyValue value={c.supplierCost} currency={c.currency} reason={UNKNOWN_REASON.catalog} align="end" />)}
        {row("− Envío", <AssumptionTag />, a.shippingCost === null ? <UnknownValue align="end" reason="Supuesto sin indicar" fixHref={fix} /> : formatMoney(a.shippingCost, c.currency))}
        {row(
          "− Devolución esperada",
          <AssumptionTag />,
          a.returnRatePct === null || a.returnCost === null ? (
            <UnknownValue align="end" reason="Supuesto sin indicar" fixHref={fix} />
          ) : (
            <span>
              {formatPercent(Number(a.returnRatePct) / 100)} × {formatMoney(a.returnCost, c.currency)} = {formatMoney(detail.margin.expectedReturnCost, c.currency)}
            </span>
          ),
        )}
        <div className="mt-1 flex justify-between gap-4 border-t border-slate-200 pt-2 text-sm/6 font-semibold text-slate-900">
          <dt>= Margen unitario estimado</dt>
          <dd className="text-right">
            {detail.margin.unitMargin === null ? (
              <UnknownValue align="end" reason={`Falta ${detail.margin.missing.join(", ")}`} fixHref={fix} />
            ) : (
              <MarginValue margin={detail.margin} currency={c.currency} align="end" />
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-3 flex items-start gap-1.5 text-xs/5 text-slate-500">
        <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={ICON_STROKE} />
        Simplificación de planificación. No incluye publicidad, comisiones de pasarela ni costos fijos.
      </p>
    </Card>
  );
}

const SEVERITY_ICON = { ALTA: CircleAlert, MEDIA: TriangleAlert, BAJA: Info } as const;
const SEVERITY_ICON_COLOR = { ALTA: "text-red-600", MEDIA: "text-amber-600", BAJA: "text-slate-400" } as const;

function RisksCard({ detail }: { detail: CandidateDetail }) {
  const b = detail.breakdown;
  return (
    <Card title="Riesgos" icon={TriangleAlert} description="Detectados por la IA en los datos del catálogo. Cada riesgo resta puntos según su severidad.">
      {detail.breakdownInvalid ? (
        <p className="flex items-center gap-2 text-sm/5 text-slate-700"><UnknownValue /> No se pudieron leer los riesgos guardados.</p>
      ) : !b ? (
        <p className="text-sm/5 text-slate-600">Los riesgos aparecen tras analizar el candidato.</p>
      ) : b.risks.length === 0 ? (
        <p className="flex items-center gap-2 text-sm/5 text-slate-700">
          <CircleCheck aria-hidden className="h-4 w-4 text-emerald-600" strokeWidth={ICON_STROKE} />
          La IA no detectó riesgos en los datos disponibles.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200/80">
          {b.risks.map((risk: Risk, i) => {
            const Icon = SEVERITY_ICON[risk.severity];
            const blocks = risk.severity === "ALTA" || (HIGH_RISK_KINDS as readonly string[]).includes(risk.kind);
            return (
              <li key={i} className="flex gap-3 py-3">
                <Icon aria-hidden className={clsx("mt-0.5 h-4 w-4 shrink-0", SEVERITY_ICON_COLOR[risk.severity])} strokeWidth={ICON_STROKE} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm/5 font-medium text-slate-900">
                    {RISK_LABEL[risk.kind]}
                    <Badge tone={SEVERITY_TONE[risk.severity]}>{SEVERITY_LABEL[risk.severity]}</Badge>
                    <span className="text-xs/5 font-normal text-slate-500 tabular-nums">−{RISK_PENALTY[risk.severity]} puntos</span>
                  </p>
                  <p className="mt-1 text-[13px]/5 text-slate-600"><span className="sr-only">Evidencia citada por la IA: </span>“{risk.evidence}”</p>
                  {blocks ? <p className="mt-1 text-xs/5 text-slate-500">Impide la importación automática</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function MissingCard({ detail, canSettings }: { detail: CandidateDetail; canSettings: boolean }) {
  const c = detail.candidate;
  const codeMissing = [...detail.margin.missing, ...(c.stock === null ? ["stock"] : []), "demanda"];
  const items = detail.missingData ?? codeMissing;
  return (
    <Card title="Datos que faltan" icon={CircleHelp}>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm/5 text-slate-700">
          <CircleCheck aria-hidden className="h-4 w-4 text-emerald-600" strokeWidth={ICON_STROKE} />
          No falta ningún dato para la puntuación.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((key) => {
            const known = MISSING_TEXT[key];
            return (
              <li key={key} className="flex items-start gap-2 text-sm/5 text-slate-700">
                <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>
                  {known ? known.text : key}{" "}
                  {known?.settings && canSettings ? <Link href={SETTINGS_ASSUMPTIONS} className="font-medium text-brand-700 hover:underline">Indicar</Link> : null}
                  {known?.importar && (c.status === "NEW" || c.status === "ANALYZED") ? <Link href="#importar" className="font-medium text-brand-700 hover:underline">Indícalo al importar</Link> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {!detail.breakdown ? <p className="mt-3 text-xs/5 text-slate-500">Tras el análisis, la IA puede añadir más.</p> : null}
    </Card>
  );
}
