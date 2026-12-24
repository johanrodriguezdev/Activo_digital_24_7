import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Compass, LoaderCircle, PackagePlus, RefreshCw, SearchX, Settings2, Sparkles, X } from "lucide-react";
import { ActionForm, Disclosure, FormActions, RadioCardsField, RowCheckbox, SelectAllCheckbox, SubmitButton, TextField } from "@/components/form";
import { Thumbnail } from "@/components/media";
import { Badge, buttonClass, EmptyState, ICON_STROKE, LinkButton, Notice, PageHeader, ResultCount, SimulatedBadge, TabNav, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getConnectionStatus } from "@/server/modules/catalog/connection";
import {
  CANDIDATE_LIST_LIMIT,
  candidateFilterParams,
  discoverJobsOverview,
  listCandidates,
  parseCandidateFilters,
  type CandidateListItem,
  type CandidateTab,
  type ParsedCandidateFilters,
} from "@/server/modules/catalog/service";
import { getScoutSettings } from "@/server/modules/catalog/settings";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { discardCandidateAction, scoutCandidatesAction, syncCatalogAction } from "./actions";
import { marginUnknownReason, UNKNOWN_REASON } from "./labels";
import { CandidateOriginBadge, ConnectionChip, MarginValue, MoneyValue, UnknownValue, VerdictBadge } from "./parts";

export const metadata: Metadata = { title: "Descubrir productos" };

const BASE = "/productos/descubrir";

function hrefFor(tab: CandidateTab, filters: Record<string, string> = {}) {
  const search = new URLSearchParams(filters);
  if (tab !== "revisar") search.set("estado", tab);
  const text = search.toString();
  return text ? `${BASE}?${text}` : BASE;
}

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const filters = parseCandidateFilters({
    estado: param(params, "estado"),
    clasificacion: param(params, "clasificacion"),
    puntuacion: param(params, "puntuacion"),
    margen: param(params, "margen"),
    categoria: param(params, "categoria"),
    origen: param(params, "origen"),
  });
  const [list, connection, settings, jobs] = await Promise.all([
    listCandidates(tenant, filters),
    getConnectionStatus(tenant),
    getScoutSettings(tenant),
    discoverJobsOverview(tenant),
  ]);
  const canWrite = can(tenant, "data:write");
  const canAi = can(tenant, "ai:run");
  const canSettings = can(tenant, "settings:manage");
  const filterParams = candidateFilterParams(filters);
  const filtered = Object.keys(filterParams).length > 0;
  const currentHref = hrefFor(filters.tab, filterParams);
  const total = list.counts.revisar + list.counts.descartados + list.counts.importados;
  const newCount = Math.min(10, list.counts.nuevos);
  const missingAssumptions = settings.shippingCost === null || settings.returnRatePct === null || settings.returnCost === null;

  // Avisos por prioridad, como máximo dos (diseño §6.4).
  const notices: ReactNode[] = [];
  if (!connection.encryptionReady) {
    notices.push(
      <Notice key="key" tone="red" title="Falta configurar la clave de cifrado del servidor">
        No se puede conectar Dropi hasta que el administrador del servidor defina <code>APP_ENCRYPTION_KEY</code>. Puedes probar con el catálogo simulado.
      </Notice>,
    );
  }
  if (connection.connected && connection.status === "ERROR") {
    notices.push(
      <Notice key="error" tone="red" title="La conexión con Dropi falló">
        {connection.lastError ?? "desconocido"}. Revisa el token o la cabecera en <Link href="/productos/descubrir/ajustes">Ajustes</Link>.
      </Notice>,
    );
  }
  if (!connection.connected) {
    notices.push(
      <Notice key="disconnected" tone="yellow" title="Dropi no está conectado">
        Conecta tu tienda con el token de integración para traer el catálogo real. Mientras tanto, puedes probar con el catálogo simulado.{" "}
        <Link href="/productos/descubrir/ajustes">Ir a ajustes</Link>
      </Notice>,
    );
  }
  if (missingAssumptions) {
    notices.push(
      <Notice key="assumptions" tone="yellow" title="Faltan supuestos de margen">
        Sin el envío, la tasa de devolución y el costo por devolución, el margen es «desconocido» y no suma puntos.{" "}
        {canSettings ? <Link href="/productos/descubrir/ajustes#supuestos">Indicarlos en ajustes</Link> : "Pide a un administrador que los indique."}
      </Notice>,
    );
  }
  if (settings.autoImportWinners && settings.memberCount > 1) {
    notices.push(
      <Notice key="paused" tone="yellow" title="Importación automática en pausa">
        Tu organización tiene {settings.memberCount} miembros. La importación automática solo funciona con un único miembro; importa los candidatos a mano.
      </Notice>,
    );
  } else if (settings.autoImportWinners && settings.memberCount === 1) {
    notices.push(
      <Notice key="auto" tone="blue">
        Importación automática activa: tras cada análisis se importan como borrador hasta {settings.maxAutoImportsPerRun} ganadores con {settings.minScoreForAutoImport} puntos o más.{" "}
        {canSettings ? <Link href="/productos/descubrir/ajustes#importacion-automatica">Cambiar</Link> : null}
      </Notice>,
    );
  }

  const working = [
    jobs.sync.active ? `Trayendo candidatos del catálogo: ${jobs.sync.active === "RUNNING" ? "en curso" : "en cola"}.` : null,
    jobs.scout.active ? `Analizando candidatos con IA: ${jobs.scout.active === "RUNNING" ? "en curso" : "en cola"}.` : null,
  ].filter((t): t is string => t !== null);

  return (
    <>
      <PageHeader
        back={{ href: "/productos", label: "Productos" }}
        title="Descubrir productos"
        description="Candidatos del catálogo de Dropi. No son productos hasta que los importas."
        meta={
          <>
            <ConnectionChip connection={connection} />
            {list.items.some((i) => i.dataOrigin === "TEST") ? <Badge tone="yellow">Hay datos simulados</Badge> : null}
          </>
        }
        actions={
          <>
            <LinkButton variant="secondary" href="/productos/descubrir/ajustes">
              <Settings2 className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
              Ajustes
            </LinkButton>
            {canAi && newCount > 0 ? (
              <ActionForm action={scoutCandidatesAction} className="max-sm:w-full">
                <input type="hidden" name="onlyNew" value="true" />
                <input type="hidden" name="max" value="10" />
                <SubmitButton pendingText="Encolando…" className="max-sm:w-full" title="Analiza hasta 10 candidatos sin analizar. Cada uno es una ejecución de IA.">
                  <Sparkles className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                  Analizar nuevos con IA ({newCount})
                </SubmitButton>
              </ActionForm>
            ) : null}
          </>
        }
      />

      {notices.slice(0, 2).map((n, i) => (
        <div key={i} className="mb-4">{n}</div>
      ))}

      {working.length > 0 ? (
        <div role="status" className="surface mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm/5">
          <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin text-blue-600 motion-reduce:animate-none" strokeWidth={ICON_STROKE} />
          <p className="min-w-0 flex-1 text-slate-700">{working.join(" ")}</p>
          <Link href="/tareas" className="text-[13px] font-medium text-brand-700 hover:underline">Ver en Tareas</Link>
          <LinkButton href={currentHref} variant="secondary" size="sm">
            <RefreshCw aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
            Actualizar
          </LinkButton>
        </div>
      ) : null}
      {jobs.sync.failedMessage ? (
        <div className="mb-4">
          <Notice tone="red">
            La última sincronización falló: {jobs.sync.failedMessage} <Link href="/tareas">Ver en Tareas</Link>
          </Notice>
        </div>
      ) : null}
      {jobs.scout.autoImport && jobs.scout.autoImport.imported > 0 ? (
        <div className="mb-4">
          <Notice tone="green">
            La última ejecución importó {jobs.scout.autoImport.imported} {jobs.scout.autoImport.imported === 1 ? "candidato" : "candidatos"} como borrador
            {jobs.scout.autoImport.flowsStarted > 0 ? ` y lanzó ${jobs.scout.autoImport.flowsStarted} ${jobs.scout.autoImport.flowsStarted === 1 ? "flujo" : "flujos"} de «Crear embudo con IA»` : ""}.{" "}
            <Link href={hrefFor("importados")}>Ver importados</Link>
          </Notice>
        </div>
      ) : null}

      {canWrite ? (
        <div className="mb-6">
          <Disclosure summary="Traer candidatos del catálogo" defaultOpen={total === 0}>
            <SyncForm connected={connection.connected} primary={total === 0} />
          </Disclosure>
        </div>
      ) : null}

      <div className="mb-4">
        <TabNav
          label="Estado de los candidatos"
          fade
          items={[
            { href: hrefFor("revisar", filterParams), label: "Por revisar", current: filters.tab === "revisar", count: list.counts.revisar },
            { href: hrefFor("descartados", filterParams), label: "Descartados", current: filters.tab === "descartados", count: list.counts.descartados },
            { href: hrefFor("importados", filterParams), label: "Importados", current: filters.tab === "importados", count: list.counts.importados },
          ]}
        />
      </div>

      <FilterBar filters={filters} categories={list.categories} />

      <CandidateResults items={list.items} filters={filters} filtered={filtered} total={total} canWrite={canWrite} canAi={canAi} canSettings={canSettings} connected={connection.connected} />
    </>
  );
}

function SyncForm({ connected, primary }: { connected: boolean; primary: boolean }) {
  const options = [
    ...(connected ? [{ value: "dropi", title: "Dropi", description: "Catálogo real de tu tienda, solo lectura." }] : []),
    { value: "simulado", title: "Catálogo simulado (TEST)", description: "Datos de prueba deterministas para practicar. Se marcan como Simulado." },
  ];
  return (
    <ActionForm action={syncCatalogAction} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <RadioCardsField name="source" legend="Fuente" options={options} defaultValue={connected ? "dropi" : "simulado"} />
        {!connected ? (
          <p className="mt-2 text-xs/5 text-slate-500">
            Para usar Dropi, conecta tu tienda en <Link href="/productos/descubrir/ajustes" className="font-medium text-brand-700 hover:underline">Ajustes</Link>.
          </p>
        ) : null}
      </div>
      <TextField name="q" label="Texto" maxLength={100} hint="Opcional. Busca en el nombre." />
      <TextField name="category" label="Categoría" maxLength={100} hint="Opcional, tal como la nombra Dropi." />
      <TextField name="minPrice" label="Precio mínimo (COP)" type="number" min={0} step={1} inputMode="numeric" />
      <TextField name="maxPrice" label="Precio máximo (COP)" type="number" min={0} step={1} inputMode="numeric" />
      <TextField name="maxItems" label="Máximo de ítems" type="number" min={1} max={200} step={1} defaultValue={50} hint="De 1 a 200." />
      <FormActions hint={<>Solo lectura: no se crea nada en Dropi. ¿Cada semana? <Link href="/tareas" className="font-medium text-brand-700 hover:underline">Prográmalo en Tareas</Link>.</>}>
        <SubmitButton variant={primary ? "primary" : "secondary"} pendingText="Encolando…">Traer candidatos</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}

function FilterBar({ filters, categories }: { filters: ParsedCandidateFilters; categories: string[] }) {
  return (
    <form className="filter-bar" role="search">
      {filters.tab !== "revisar" ? <input type="hidden" name="estado" value={filters.tab} /> : null}
      <label className="filter-label">
        Clasificación
        <select name="clasificacion" defaultValue={filters.verdict ?? ""} className="field-control">
          <option value="">Todas</option>
          <option value="ganador">Ganador</option>
          <option value="prometedor">Prometedor</option>
          <option value="descartar">Descartar</option>
          <option value="sin-analizar">Sin analizar</option>
        </select>
      </label>
      <label className="filter-label">
        Puntuación mínima
        <select name="puntuacion" defaultValue={filters.minScore !== undefined ? String(filters.minScore) : ""} className="field-control">
          <option value="">Cualquiera</option>
          <option value="45">45 o más</option>
          <option value="70">70 o más (umbral de ganador)</option>
        </select>
      </label>
      <label className="filter-label">
        Margen mínimo
        <input type="number" name="margen" min={0} step={1000} inputMode="numeric" placeholder="COP" defaultValue={filters.minMargin ?? ""} className="field-control" />
      </label>
      <label className="filter-label">
        Categoría
        <select name="categoria" defaultValue={filters.category ?? ""} className="field-control">
          <option value="">Todas las categorías</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label className="filter-label">
        Origen
        <select name="origen" defaultValue={filters.origin ?? ""} className="field-control">
          <option value="">Todos los orígenes</option>
          <option value="dropi">Dropi (real)</option>
          <option value="simulado">Simulado (TEST)</option>
        </select>
      </label>
      <button className="btn btn-secondary">Filtrar</button>
    </form>
  );
}

function CandidateResults({ items, filters, filtered, total, canWrite, canAi, canSettings, connected }: {
  items: CandidateListItem[];
  filters: ParsedCandidateFilters;
  filtered: boolean;
  total: number;
  canWrite: boolean;
  canAi: boolean;
  canSettings: boolean;
  connected: boolean;
}) {
  if (items.length === 0) {
    if (filtered) {
      return (
        <EmptyState
          icon={SearchX}
          title="Sin resultados"
          description="Ningún candidato coincide con los filtros."
          action={<LinkButton href={hrefFor(filters.tab)} variant="secondary">Limpiar filtros</LinkButton>}
        />
      );
    }
    if (filters.tab === "descartados") return <EmptyState bare title="No hay candidatos descartados." />;
    if (filters.tab === "importados") return <EmptyState bare title="Aún no has importado ningún candidato." />;
    if (total > 0) return <EmptyState bare title="No quedan candidatos por revisar." />;
    if (!canWrite) return <EmptyState icon={Compass} title="Aún no hay candidatos" description="Cuando alguien traiga candidatos, aparecerán aquí." />;
    return (
      <EmptyState
        icon={Compass}
        title="Aún no hay candidatos"
        description={connected ? "Trae productos del catálogo de Dropi para analizarlos y decidir cuáles importar." : "Conecta Dropi para traer su catálogo o prueba primero con el catálogo simulado."}
        action={
          <>
            {!connected && canSettings ? <LinkButton href="/productos/descubrir/ajustes">Conectar Dropi</LinkButton> : null}
            <ActionForm action={syncCatalogAction}>
              <input type="hidden" name="source" value={connected ? "dropi" : "simulado"} />
              <SubmitButton variant={connected ? "primary" : "secondary"} pendingText="Encolando…">
                {connected ? "Traer candidatos de Dropi" : "Probar con el catálogo simulado"}
              </SubmitButton>
            </ActionForm>
          </>
        }
      />
    );
  }

  const showActions = canWrite || canAi;
  const reviewing = filters.tab === "revisar";
  return (
    <>
      <ActionForm action={scoutCandidatesAction}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 [&>p]:mb-0">
          <ResultCount count={items.length} noun={["candidato", "candidatos"]} filtered={filtered} clearHref={hrefFor(filters.tab)} limit={CANDIDATE_LIST_LIMIT} />
          {canAi && reviewing ? (
            <SubmitButton
              variant="secondary"
              size="sm"
              name="intent"
              value="analizar"
              pendingText="Encolando…"
              confirm="Se analizarán {n} candidatos con IA (una ejecución por candidato)."
              confirmOne="Se analizará 1 candidato con IA."
            >
              <Sparkles className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
              Analizar seleccionados
            </SubmitButton>
          ) : null}
        </div>
        {filters.minMargin !== undefined ? <p className="-mt-2 mb-3 px-1 text-xs/5 text-slate-500">Los candidatos con margen desconocido no aparecen con este filtro.</p> : null}
        <Table>
          <thead>
            <tr>
              {canAi && reviewing ? <Th className="w-10"><SelectAllCheckbox label="Marcar todos" /></Th> : null}
              <Th>Candidato</Th>
              <Th hideBelow="lg">Categoría</Th>
              <Th hideBelow="md" className="text-right">Costo</Th>
              <Th hideBelow="md" className="text-right">Precio sugerido</Th>
              <Th hideBelow="sm" className="text-right"><span title="Estimación con supuestos">Margen est.</span></Th>
              <Th hideBelow="md" className="text-right">Stock</Th>
              <Th className="text-right">Puntuación</Th>
              <Th hideBelow="sm">Clasificación</Th>
              <Th hideBelow="lg">Sincronizado</Th>
              {showActions ? <Th><span className="sr-only">Acciones</span></Th> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id}>
                {canAi && reviewing ? <Td className="w-10"><RowCheckbox value={c.id} label={`Seleccionar ${c.name}`} /></Td> : null}
                <Td>
                  <div className="flex min-w-0 items-start gap-3">
                    <Thumbnail src={c.imageUrl} alt="" size="sm" />
                    <div className="min-w-0">
                      <TableLink href={`${BASE}/${c.id}`}>{c.name}</TableLink>
                      <p className="text-xs/5 text-slate-500">
                        {c.category ?? "Sin categoría"} · {c.supplierName ?? (c.source === "simulado" ? "Catálogo simulado" : "Dropi")}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <CandidateOriginBadge dataOrigin={c.dataOrigin} />
                        <SimulatedBadge simulated={c.simulatedAnalysis} />
                        <span className="sm:hidden"><VerdictBadge verdict={c.verdict} /></span>
                      </div>
                      <p className="mt-1 text-xs/5 text-slate-600 sm:hidden">
                        Margen: <MarginValue margin={c.margin} compact reason={marginUnknownReason(c.margin.missing)} />
                      </p>
                    </div>
                  </div>
                </Td>
                <Td hideBelow="lg">{c.category ?? "—"}</Td>
                <Td hideBelow="md" className="text-right"><MoneyValue value={c.supplierCost} reason={UNKNOWN_REASON.catalog} align="end" /></Td>
                <Td hideBelow="md" className="text-right"><MoneyValue value={c.suggestedPrice} reason={UNKNOWN_REASON.catalog} align="end" /></Td>
                <Td hideBelow="sm" className="text-right"><MarginValue margin={c.margin} reason={marginUnknownReason(c.margin.missing)} align="end" /></Td>
                <Td hideBelow="md" className="text-right tabular-nums">
                  {c.stock === null ? <UnknownValue reason={UNKNOWN_REASON.catalog} align="end" /> : c.stock === 0 ? <Badge dot tone="red">Sin stock</Badge> : c.stock}
                </Td>
                <Td className="text-right">
                  {c.score === null ? (
                    <span className="text-xs/5 text-slate-500">Sin analizar</span>
                  ) : (
                    <span className="font-semibold text-slate-900 tabular-nums">{c.score}<span className="font-normal text-slate-500">/100</span></span>
                  )}
                </Td>
                <Td hideBelow="sm"><VerdictBadge verdict={c.verdict} /></Td>
                <Td hideBelow="lg" className="whitespace-nowrap text-slate-500">{formatDate(c.syncedAt)}</Td>
                {showActions ? (
                  <Td>
                    <RowActions candidate={c} canWrite={canWrite} canAi={canAi} />
                  </Td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </Table>
      </ActionForm>
      {/* Un formulario de descarte por fila, fuera de la tabla (no se anidan formularios): el botón de la fila lo envía con `form`. */}
      {canWrite
        ? items
            .filter((c) => c.status === "NEW" || c.status === "ANALYZED")
            .map((c) => (
              <ActionForm key={c.id} id={`descartar-${c.id}`} action={discardCandidateAction.bind(null, c.id)} confirmLabel="Descartar">
                <input type="hidden" name="candidato" value={c.id} />
              </ActionForm>
            ))
        : null}
    </>
  );
}

function RowActions({ candidate: c, canWrite, canAi }: { candidate: CandidateListItem; canWrite: boolean; canAi: boolean }) {
  const open = c.status === "NEW" || c.status === "ANALYZED";
  return (
    <div className="flex justify-end gap-1">
      {c.status === "NEW" && canAi ? (
        <SubmitButton variant="secondary" size="sm" name="intent" value={`analizar:${c.id}`} pendingText="…" className="max-sm:w-10 max-sm:px-0" title={`Analizar ${c.name}`}>
          <Sparkles className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
          <span className="max-sm:sr-only">Analizar</span>
        </SubmitButton>
      ) : null}
      {c.status === "ANALYZED" && c.verdict !== "DESCARTAR" && canWrite ? (
        <LinkButton href={`${BASE}/${c.id}#importar`} variant="secondary" size="sm" className="max-sm:w-10 max-sm:px-0" title={`Importar ${c.name}`}>
          <PackagePlus className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
          <span className="max-sm:sr-only">Importar</span>
        </LinkButton>
      ) : null}
      {c.status === "IMPORTED" && c.importedProductId ? (
        <LinkButton href={`/productos/${c.importedProductId}`} variant="ghost" size="sm">Ver producto</LinkButton>
      ) : null}
      {open && canWrite ? (
        <button
          type="submit"
          form={`descartar-${c.id}`}
          data-confirm={`«${c.name}» dejará de aparecer en Por revisar. No se puede deshacer.`}
          data-confirm-tone="danger"
          title="Descartar"
          className={buttonClass("ghost", "text-red-700 hover:bg-red-50 hover:text-red-800 max-sm:w-10 max-sm:px-0", "sm")}
        >
          <X className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
          <span className="sr-only">Descartar {c.name}</span>
        </button>
      ) : null}
    </div>
  );
}
