import "server-only";
import { enqueueDueScheduledTasks, enqueueSystemJob, recoverStaleJobs, runNextJob } from "./service";

export interface WorkerOptions {
  workerId: string;
  /** Procesa lo que haya y termina (útil en pruebas manuales o con un cron externo). */
  once?: boolean;
  pollMs?: number;
  maintenanceMs?: number;
  signal?: AbortSignal;
  log?: (message: string) => void;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });

async function maintenance(now: Date, log: (m: string) => void) {
  const recovered = await recoverStaleJobs(now);
  if (recovered) log(`${recovered} tarea(s) recuperada(s) de un proceso detenido`);
  const scheduled = await enqueueDueScheduledTasks(now);
  if (scheduled) log(`${scheduled} tarea(s) programada(s) encolada(s)`);
  // Una limpieza al día como máximo, aunque haya varios procesos.
  await enqueueSystemJob("system.cleanup", {}, { idempotencyKey: `cleanup:${now.toISOString().slice(0, 10)}` });
}

/** Bucle del proceso de trabajo: una tarea a la vez. `scripts/worker.mts` arranca varios (WORKER_CONCURRENCY). */
export async function runWorker({ workerId, once = false, pollMs = 2_000, maintenanceMs = 60_000, signal, log = console.log }: WorkerOptions) {
  let lastMaintenance = 0;
  log(`Proceso de trabajo ${workerId} iniciado${once ? " (una pasada)" : ""}`);
  while (!signal?.aborted) {
    try {
      if (Date.now() - lastMaintenance >= maintenanceMs) {
        await maintenance(new Date(), log);
        lastMaintenance = Date.now();
      }
      const ran = await runNextJob(workerId);
      if (ran) {
        log(`${ran.job.type} ${ran.job.id}: ${ran.outcome} (intento ${ran.job.attempts}/${ran.job.maxAttempts})`);
        continue;
      }
      if (once) break;
    } catch (error) {
      // Fallo de infraestructura (p. ej. la base de datos no responde): se espera y se reintenta.
      log(`Error del proceso de trabajo: ${error instanceof Error ? error.message : String(error)}`);
      if (once) throw error;
    }
    await wait(pollMs, signal);
  }
  log(`Proceso de trabajo ${workerId} detenido`);
}
