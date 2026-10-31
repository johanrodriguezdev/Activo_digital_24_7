// Gestión del clúster PostgreSQL local del proyecto.
// Uso: node scripts/db.mjs <init|start|stop|status>
// Los datos viven en .local/pgdata (ignorado por Git). Usuario, contraseña, puerto y nombres
// de base de datos se leen de DATABASE_URL y DATABASE_URL_TEST en .env.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".local", "pgdata");
const logFile = join(root, ".local", "postgres.log");
const isWindows = process.platform === "win32";

function findPgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  if (isWindows) {
    // Solo instalaciones de servidor completas: una instalación de "herramientas de línea de
    // comandos" trae pg_ctl/initdb pero no la carpeta share necesaria para crear un clúster.
    for (const version of ["18", "17", "16"]) {
      const base = `C:\\Program Files\\PostgreSQL\\${version}`;
      if (existsSync(join(base, "bin", "pg_ctl.exe")) && existsSync(join(base, "share", "postgres.bki"))) {
        return join(base, "bin");
      }
    }
  }
  return ""; // usar PATH
}

const pgBin = findPgBin();
const bin = (name) => (pgBin ? join(pgBin, isWindows ? `${name}.exe` : name) : name);

function parseUrl(name) {
  const raw = process.env[name];
  if (!raw) {
    console.error(`Falta ${name} en .env. Ejecuta "npm run setup" primero.`);
    process.exit(1);
  }
  const url = new URL(raw);
  return {
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    host: url.hostname,
    port: url.port || "5432",
    database: url.pathname.replace(/^\//, ""),
  };
}

function run(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (result.error) {
    console.error(`No se pudo ejecutar ${cmd}: ${result.error.message}`);
    console.error("Configura PG_BIN en .env con la carpeta bin de PostgreSQL.");
    process.exit(1);
  }
  return result.status ?? 1;
}

const main = parseUrl("DATABASE_URL");
const test = parseUrl("DATABASE_URL_TEST");
const pgEnv = { ...process.env, PGPASSWORD: main.password };

function isRunning() {
  if (!existsSync(dataDir)) return false;
  return spawnSync(bin("pg_ctl"), ["status", "-D", dataDir], { stdio: "ignore" }).status === 0;
}

function start() {
  if (!existsSync(dataDir)) {
    console.error('El clúster no existe. Ejecuta "npm run db:init".');
    process.exit(1);
  }
  if (isRunning()) {
    console.log(`PostgreSQL ya está en ejecución (puerto ${main.port}).`);
    return;
  }
  // stdio "ignore": el proceso postgres hereda los descriptores de pg_ctl; si heredara la
  // consola, cualquier tubería (p. ej. `npm run db:start | tail`) quedaría abierta para siempre.
  // La salida del servidor va al archivo de log.
  const status = run(bin("pg_ctl"), ["start", "-w", "-D", dataDir, "-l", logFile, "-o", `-p ${main.port}`], {
    stdio: "ignore",
  });
  if (status !== 0) {
    console.error(`No se pudo iniciar PostgreSQL. Revisa ${logFile}`);
    process.exit(status);
  }
  console.log(`PostgreSQL iniciado en el puerto ${main.port}.`);
}

function createDatabase(database) {
  const exists = spawnSync(
    bin("psql"),
    ["-h", main.host, "-p", main.port, "-U", main.user, "-d", "postgres", "-tAc", `SELECT 1 FROM pg_database WHERE datname='${database}'`],
    { env: pgEnv, encoding: "utf8" },
  );
  if (exists.stdout?.trim() === "1") {
    console.log(`La base de datos ${database} ya existe.`);
    return;
  }
  const status = run(bin("createdb"), ["-h", main.host, "-p", main.port, "-U", main.user, "-E", "UTF8", database], { env: pgEnv });
  if (status !== 0) process.exit(status);
  console.log(`Base de datos ${database} creada.`);
}

function init() {
  if (!/^[a-z_][a-z0-9_]*$/.test(main.database) || !/^[a-z_][a-z0-9_]*$/.test(test.database)) {
    console.error("Los nombres de base de datos solo pueden contener minúsculas, números y guiones bajos.");
    process.exit(1);
  }
  if (existsSync(dataDir)) {
    console.log("El clúster ya existe en .local/pgdata.");
  } else {
    mkdirSync(join(root, ".local"), { recursive: true });
    const pwFile = join(root, ".local", "pwfile.tmp");
    writeFileSync(pwFile, main.password, { encoding: "utf8", mode: 0o600 });
    try {
      const status = run(bin("initdb"), [
        "-D", dataDir, "-U", main.user, "--pwfile", pwFile, "--auth", "scram-sha-256", "-E", "UTF8", "--locale", "C",
      ]);
      if (status !== 0) process.exit(status);
    } finally {
      rmSync(pwFile, { force: true });
    }
  }
  start();
  createDatabase(main.database);
  createDatabase(test.database);
}

function stop() {
  if (!isRunning()) {
    console.log("PostgreSQL no está en ejecución.");
    return;
  }
  run(bin("pg_ctl"), ["stop", "-D", dataDir, "-m", "fast"]);
}

const command = process.argv[2];
switch (command) {
  case "init": init(); break;
  case "start": start(); break;
  case "stop": stop(); break;
  case "status":
    console.log(isRunning() ? `En ejecución (puerto ${main.port}).` : "Detenido.");
    break;
  default:
    console.log("Uso: node scripts/db.mjs <init|start|stop|status>");
    process.exit(1);
}
