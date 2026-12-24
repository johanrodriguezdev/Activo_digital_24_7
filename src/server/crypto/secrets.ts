import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { PolicyError } from "@/server/errors";

// Cifrado de secretos por organización (p. ej. el token de Dropi) con AES-256-GCM. La clave maestra
// sale de APP_ENCRYPTION_KEY (32 bytes en hexadecimal o base64). Su valor nunca se imprime, se registra
// ni se incluye en un mensaje de error. Formato del blob: "v1:<iv>:<tag>:<ct>", cada parte en base64.

type Env = Record<string, string | undefined>;

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Datos adicionales autenticados: ligan el texto cifrado a la versión del formato. */
const AAD = Buffer.from("airos:v1", "utf8");
const DECRYPT_ERROR = "No se pudo descifrar el secreto.";

export class EncryptionKeyMissingError extends PolicyError {
  constructor() {
    super("Falta configurar APP_ENCRYPTION_KEY (32 bytes en base64 o hexadecimal) en el servidor.");
    this.name = "EncryptionKeyMissingError";
  }
}

/** Clave de 32 bytes o null si falta o no es válida. Primero hexadecimal de 64 caracteres; después base64. */
function readKey(env: Env): Buffer | null {
  const raw = env.APP_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) return null;
  const decoded = Buffer.from(raw, "base64");
  return decoded.length === 32 ? decoded : null;
}

function requireKey(env: Env): Buffer {
  const key = readKey(env);
  if (!key) throw new EncryptionKeyMissingError();
  return key;
}

/** ¿Hay una clave válida? Solo comprueba la longitud; no devuelve ni registra el valor. */
export function isEncryptionConfigured(env: Env = process.env): boolean {
  return readKey(env) !== null;
}

export function encryptSecret(plain: string, env: Env = process.env): string {
  const key = requireKey(env);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptSecret(blob: string, env: Env = process.env): string {
  const key = requireKey(env);
  const parts = blob.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new PolicyError(DECRYPT_ERROR);
  const [, ivB64, tagB64, ctB64] = parts as [string, string, string, string];
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(ctB64, "base64");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new PolicyError(DECRYPT_ERROR);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Texto o etiqueta manipulados, o clave distinta: mensaje genérico, sin detalles.
    throw new PolicyError(DECRYPT_ERROR);
  }
}
