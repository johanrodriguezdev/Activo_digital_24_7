// `npm run app`: base de datos, aplicación y agentes con un solo comando. Ctrl+C lo detiene todo
// (la base de datos queda en marcha; se para con `npm run db:stop`).
import { spawn, spawnSync } from "node:child_process";

const node = process.execPath;
const started = spawnSync(node, ["scripts/db.mjs", "start"], { stdio: "inherit" });
if (started.status !== 0) process.exit(started.status ?? 1);

const children = [
  spawn(node, ["node_modules/next/dist/bin/next", "dev"], { stdio: "inherit" }),
  spawn(node, ["node_modules/tsx/dist/cli.mjs", "--conditions=react-server", "--tsconfig", "tsconfig.json", "scripts/worker.mts"], { stdio: "inherit" }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  process.exitCode = code;
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
// Ctrl+C ya llega a los procesos hijos: aquí solo se evita terminar antes que ellos.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
