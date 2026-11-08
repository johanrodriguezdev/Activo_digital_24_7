import type { Metadata } from "next";
import Link from "next/link";
import { Bot, CalendarClock, CalendarPlus, Sparkles, Workflow } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, EmptyState, JobResultSummary, Notice, PageHeader, SimulatedBadge, Stat, Table, Td, Th, type Tone } from "@/components/ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { jobDefinition } from "@/server/modules/jobs/registry";
import { describeJobResult } from "@/server/modules/jobs/results";
import { isFinished, listJobs, listScheduledTasks, schedulableJobTypes } from "@/server/modules/jobs/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import {
  cancelJobAction,
  createScheduleAction,
  deleteScheduleAction,
  enqueueFollowupsAction,
  enqueueSalesAgentAction,
  retryJobAction,
  runScheduleNowAction,
  toggleScheduleAction,
} from "./actions";

export const metadata: Metadata = { title: "Tareas automáticas" };

const TONE: Record<string, Tone> = { PENDING: "yellow", RUNNING: "blue", SUCCEEDED: "green", FAILED: "red", CANCELLED: "gray" };
const INTERVALS = [
  { value: "60", label: "Cada hora" },
  { value: "360", label: "Cada 6 horas" },
  { value: "1440", label: "Cada día" },
  { value: "10080", label: "Cada semana" },
];

function intervalLabel(minutes: number) {
  return INTERVALS.find((i) => i.value === String(minutes))?.label ?? `Cada ${formatNumber(minutes)} min`;
}

/** Resultado legible para la redacción del embudo y el flujo de página de venta; el resto, JSON truncado. */
function JobResultCell({ type, result, payload }: { type: string; result: unknown; payload: unknown }) {
  const described = describeJobResult(type, result);
  if (!described) return <code className="break-all text-slate-600">{JSON.stringify(result).slice(0, 300)}</code>;
  const linkClass = "text-xs font-medium text-brand-700 hover:underline";
  if (described.flow) {
    const { flow } = described;
    return (
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-1.5 text-slate-600">
          Estado: {flow.statusLabel}
          <SimulatedBadge simulated={flow.simulated} />
        </p>
        <JobResultSummary density="compact" counts={described.counts} lines={described.lines.slice(0, 2)} empty="Sin notas." />
        {flow.productId ? <Link href={`/productos/${flow.productId}/pagina-ia/${flow.flowId}`} className={linkClass}>Ver el flujo</Link> : null}
      </div>
    );
  }
  const funnelId = payload && typeof payload === "object" && "funnelId" in payload && typeof payload.funnelId === "string" ? payload.funnelId : null;
  return (
    <div className="flex flex-col gap-1">
      <JobResultSummary density="compact" counts={described.counts} lines={described.lines} />
      {funnelId ? <Link href={`/embudos/${funnelId}`} className={linkClass}>Ver embudo</Link> : null}
    </div>
  );
}

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const query = await searchParams;
  const filters = { status: param(query, "status") };
  const [{ jobs, counts, workerIdle, checkedAt }, schedules] = await Promise.all([listJobs(tenant, filters), listScheduledTasks(tenant)]);
  const manage = can(tenant, "jobs:manage");
  const canRunAi = can(tenant, "ai:run") && can(tenant, "data:write");
  const now = checkedAt.getTime();
  const salesAgentSchedule = schedules.find((s) => s.jobType === "crm.qualify-leads");

  return (
    <>
      <PageHeader icon={Workflow} title="Tareas automáticas" description="Trabajo en segundo plano con reintentos, prioridades y cancelación. Las tareas crean borradores y sugerencias; nunca envían mensajes ni gastan dinero." />
      {workerIdle ? (
        <div className="mb-4"><Notice tone="yellow">Hay tareas pendientes desde hace más de 5 minutos. ¿Está en marcha el proceso de trabajo? Arráncalo con <code>npm run worker</code>.</Notice></div>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5 max-sm:[&>*:last-child]:col-span-2">
        {(["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "CANCELLED"] as const).map((s) => (
          <Stat key={s} label={label("jobStatus", s)} value={formatNumber(counts[s] ?? 0)} tone={s === "FAILED" && counts[s] ? "danger" : "default"} />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <form className="filter-bar">
            <select name="status" defaultValue={filters.status ?? ""} aria-label="Estado" className="field-control">
              <option value="">Todos los estados</option>
              {optionsOf("jobStatus").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button className="btn btn-secondary">Filtrar</button>
          </form>
          {jobs.length === 0 ? (
            <EmptyState icon={Workflow} title="Sin tareas" description="Aquí aparecen las tareas en cola, en ejecución y terminadas de las últimas semanas." />
          ) : (
            <Table>
              <thead><tr><Th>Tarea</Th><Th hideBelow="sm">Estado</Th><Th hideBelow="lg" className="text-right">Intentos</Th><Th>Resultado</Th><Th><span className="sr-only">Acciones</span></Th></tr></thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <Td className="sm:min-w-44">
                      <p className="font-medium text-slate-900">{jobDefinition(job.type)?.label ?? job.type}</p>
                      <span className="mt-0.5 block text-xs/5 text-slate-500 tabular-nums">
                        {formatDateTime(job.createdAt)} · Prioridad {job.priority}{job.status === "PENDING" && job.runAt.getTime() > now ? ` · desde ${formatDateTime(job.runAt)}` : ""}
                      </span>
                      <span className="mt-1 flex sm:hidden"><Badge dot tone={TONE[job.status]}>{label("jobStatus", job.status)}</Badge></span>
                    </Td>
                    <Td hideBelow="sm"><Badge dot tone={TONE[job.status]}>{label("jobStatus", job.status)}</Badge></Td>
                    <Td hideBelow="lg" className="text-right tabular-nums">{job.attempts}/{job.maxAttempts}</Td>
                    <Td className="max-w-sm text-xs/5 sm:min-w-48">
                      {job.lastError ? <p className="text-red-700"><span className="sr-only">Error: </span>{job.lastError}</p> : null}
                      {job.result !== null && job.status === "SUCCEEDED" ? <JobResultCell type={job.type} result={job.result} payload={job.payload} /> : null}
                      {job.durationMs !== null ? <p className="text-slate-500">{formatNumber(job.durationMs / 1000, 1)} s</p> : null}
                    </Td>
                    <Td>
                      {!isFinished(job.status) && (manage || job.createdById === tenant.userId) ? (
                        <ActionForm action={cancelJobAction.bind(null, job.id)} confirmMessage="¿Cancelar la tarea?"><SubmitButton variant="ghost">Cancelar</SubmitButton></ActionForm>
                      ) : null}
                      {manage && (job.status === "FAILED" || job.status === "CANCELLED") ? (
                        <ActionForm action={retryJobAction.bind(null, job.id)}><SubmitButton variant="ghost">Reintentar</SubmitButton></ActionForm>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {canRunAi || manage ? (
            <Card icon={Bot} title="Agente comercial"
              description="Clasifica a cada comprador nuevo o con actividad (caliente, tibio o frío) y deja redactado el mensaje para los calientes y tibios. No envía nada: tú revisas y envías desde la ficha del prospecto.">
              <div className="flex flex-col gap-3">
                {salesAgentSchedule ? (
                  <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                    <Badge dot tone={salesAgentSchedule.enabled ? "green" : "gray"}>{salesAgentSchedule.enabled ? "Trabajando" : "Pausado"}</Badge>
                    {intervalLabel(salesAgentSchedule.intervalMinutes)}{salesAgentSchedule.enabled ? ` · próxima: ${formatDateTime(salesAgentSchedule.nextRunAt)}` : ""}
                  </p>
                ) : manage ? (
                  <ActionForm action={createScheduleAction} className="flex flex-col gap-3">
                    <input type="hidden" name="name" value="Agente comercial" />
                    <input type="hidden" name="jobType" value="crm.qualify-leads" />
                    <input type="hidden" name="maxLeads" value="10" />
                    <SelectField name="intervalMinutes" label="Revisar compradores" defaultValue="60" options={INTERVALS} />
                    <div className="flex justify-end"><SubmitButton>Activar agente comercial</SubmitButton></div>
                  </ActionForm>
                ) : <p className="text-sm text-slate-500">Pide a un administrador que lo active.</p>}
                {canRunAi ? (
                  <ActionForm action={enqueueSalesAgentAction} className="flex justify-end border-t border-slate-100 pt-3">
                    <input type="hidden" name="maxLeads" value="20" />
                    <SubmitButton variant="secondary" size="sm">Clasificar pendientes ahora</SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            </Card>
          ) : null}

          {canRunAi ? (
            <Card icon={Sparkles} title="Sugerir seguimientos ahora">
              <ActionForm action={enqueueFollowupsAction} className="flex flex-col gap-3">
                <p className="text-sm/6 text-pretty text-slate-600">El asistente propone el siguiente paso para prospectos reales abiertos sin tareas pendientes. Crea tareas en Seguimientos; no contacta a nadie. Consume cuota de IA.</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <TextField name="maxLeads" label="Máximo de prospectos" type="number" min={1} max={20} defaultValue="5" />
                  <TextField name="staleDays" label="Sin cambios desde hace (días)" type="number" min={1} max={90} defaultValue="7" />
                </div>
                <div className="flex justify-end"><SubmitButton variant="secondary">Poner en cola</SubmitButton></div>
              </ActionForm>
            </Card>
          ) : null}

          <Card icon={CalendarClock} title="Programaciones" description={schedules.length ? `${schedules.filter((s) => s.enabled).length} de ${schedules.length} activas` : undefined}>
            {schedules.length === 0 ? <p className="text-sm text-slate-500">Sin tareas periódicas. Crea una abajo para que se ejecute sola.</p> : (
              <ul className="flex flex-col gap-3">
                {schedules.map((s) => (
                  <li key={s.id} className="rounded-xl border border-slate-200 p-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="font-medium text-slate-900">{s.name}</strong>
                      <Badge dot tone={s.enabled ? "green" : "gray"}>{s.enabled ? "Activa" : "Pausada"}</Badge>
                    </div>
                    <p className="mt-1 text-xs/5 text-slate-500 tabular-nums">
                      {jobDefinition(s.jobType)?.label ?? s.jobType} · {intervalLabel(s.intervalMinutes)} · {s.enabled ? `próxima: ${formatDateTime(s.nextRunAt)}` : "no se ejecuta"}
                      {s.lastRunAt ? ` · última: ${formatDateTime(s.lastRunAt)}` : ""}
                    </p>
                    {manage ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <ActionForm action={runScheduleNowAction.bind(null, s.id)}><SubmitButton variant="ghost">Ejecutar ahora</SubmitButton></ActionForm>
                        <ActionForm action={toggleScheduleAction.bind(null, s.id, !s.enabled)}><SubmitButton variant="ghost">{s.enabled ? "Pausar" : "Activar"}</SubmitButton></ActionForm>
                        <ActionForm action={deleteScheduleAction.bind(null, s.id)} confirmMessage="¿Eliminar la programación? Las tareas ya ejecutadas se conservan."><SubmitButton variant="ghost">Eliminar</SubmitButton></ActionForm>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {manage ? (
            <Card icon={CalendarPlus} title="Nueva programación">
              <ActionForm action={createScheduleAction} className="flex flex-col gap-3">
                <TextField name="name" label="Nombre" defaultValue="Seguimientos diarios" maxLength={120} required />
                <SelectField name="jobType" label="Tarea" defaultValue="crm.suggest-followups" options={schedulableJobTypes().map((t) => ({ value: t.type, label: t.label }))} hint={schedulableJobTypes().find((t) => t.type === "crm.suggest-followups")?.description} />
                <SelectField name="intervalMinutes" label="Frecuencia" defaultValue="1440" options={INTERVALS} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <TextField name="maxLeads" label="Máximo de prospectos por ejecución" type="number" min={1} max={20} defaultValue="5" />
                  <TextField name="staleDays" label="Sin cambios desde hace (días)" type="number" min={1} max={90} defaultValue="7" />
                </div>
                <div className="flex justify-end"><SubmitButton variant="secondary">Programar</SubmitButton></div>
              </ActionForm>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
