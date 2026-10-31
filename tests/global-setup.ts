import "dotenv/config";
import { execSync } from "node:child_process";
import pg from "pg";

/** Recrea el esquema de la base de datos de pruebas y aplica todas las migraciones. */
export default async function setup() {
  const url = process.env.DATABASE_URL_TEST!;
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `No se pudo conectar a la base de datos de pruebas. ¿Está PostgreSQL en ejecución? (npm run db:start)\n${String(error)}`,
    );
  }
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await client.end();

  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
