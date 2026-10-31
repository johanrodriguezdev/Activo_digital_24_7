// Crea el archivo .env a partir de .env.example con secretos aleatorios.
// No sobrescribe un .env existente.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const envPath = resolve(root, ".env");

if (existsSync(envPath)) {
  console.log(".env ya existe; no se modifica.");
  process.exit(0);
}

const dbPassword = randomBytes(18).toString("base64url");
const authSecret = randomBytes(32).toString("base64url");

const content = readFileSync(resolve(root, ".env.example"), "utf8")
  .replaceAll("CAMBIAR_PASSWORD", dbPassword)
  .replace("CAMBIAR_POR_UNA_CADENA_ALEATORIA_LARGA", authSecret);

writeFileSync(envPath, content, { encoding: "utf8", flag: "wx" });
console.log(".env creado con una contraseña de base de datos y un secreto de sesión aleatorios.");
