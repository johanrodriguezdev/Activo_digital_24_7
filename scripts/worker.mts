// Proceso de trabajo de la cola de tareas: `npm run worker` (o `npm run worker -- --once`).
import { existsSync } from "node:fs";
import { hostname } from "node:os";

if (existsSync(".env")) process.loadEnvFile(".env");

const { runWorker } = await import("@/server/modules/jobs/worker");
const { db } = await import("@/server/db");

const controller = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`${sig} recibido: se termina la tarea en curso y se detiene.`);
    controller.abort();
  });
}

const poll = Number(process.env.WORKER_POLL_INTERVAL_MS);
const pollMs = Number.isInteger(poll) && poll >= 200 && poll <= 60_000 ? poll : 2_000;

const parallel = Number(process.env.WORKER_CONCURRENCY);
const concurrency = Number.isInteger(parallel) && parallel >= 1 && parallel <= 8 ? parallel : 3;

try {
  // Varios bucles en el mismo proceso: los pasos independientes de un lanzamiento corren a la vez.
  // Solo el primero hace el mantenimiento de la cola.
  await Promise.all(Array.from({ length: concurrency }, (_, i) => runWorker({
    workerId: `${hostname()}:${process.pid}:${i + 1}`, once: process.argv.includes("--once"), pollMs, signal: controller.signal,
    ...(i > 0 ? { maintenanceMs: Infinity } : {}),
  })));
} finally {
  await db.$disconnect();
}
