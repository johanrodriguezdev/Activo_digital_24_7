import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, EncryptionKeyMissingError, isEncryptionConfigured } from "@/server/crypto/secrets";

// Claves fijas SOLO para estas pruebas, pasadas por `env` (no dependen de .env).
const HEX_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
const B64_KEY = Buffer.alloc(32, 7).toString("base64");
const hexEnv = { APP_ENCRYPTION_KEY: HEX_KEY };
const b64Env = { APP_ENCRYPTION_KEY: B64_KEY };

/** Cambia un byte de la parte `index` del blob (1 = iv, 2 = etiqueta, 3 = texto cifrado). */
function tamper(blob: string, index: number) {
  const parts = blob.split(":");
  const bytes = Buffer.from(parts[index]!, "base64");
  bytes[0] = bytes[0]! ^ 0xff;
  parts[index] = bytes.toString("base64");
  return parts.join(":");
}

describe("cifrado de secretos (AES-256-GCM)", () => {
  it("recupera el texto con claves en hexadecimal y en base64", () => {
    for (const env of [hexEnv, b64Env]) {
      const blob = encryptSecret("token-de-prueba-0000-abcd", env);
      expect(blob.startsWith("v1:")).toBe(true);
      expect(blob).not.toContain("token-de-prueba");
      expect(decryptSecret(blob, env)).toBe("token-de-prueba-0000-abcd");
    }
  });

  it("dos cifrados del mismo texto dan resultados distintos (IV aleatorio)", () => {
    const a = encryptSecret("mismo-texto-123456", hexEnv);
    const b = encryptSecret("mismo-texto-123456", hexEnv);
    expect(a).not.toBe(b);
    expect(a.split(":")[1]).not.toBe(b.split(":")[1]);
  });

  it("falla si se altera el texto cifrado, la etiqueta, la versión o la clave", () => {
    const blob = encryptSecret("secreto-de-prueba-xyz", hexEnv);
    expect(() => decryptSecret(tamper(blob, 3), hexEnv)).toThrow("No se pudo descifrar el secreto.");
    expect(() => decryptSecret(tamper(blob, 2), hexEnv)).toThrow("No se pudo descifrar el secreto.");
    expect(() => decryptSecret(blob.replace(/^v1:/, "v2:"), hexEnv)).toThrow("No se pudo descifrar el secreto.");
    expect(() => decryptSecret(blob, b64Env)).toThrow("No se pudo descifrar el secreto.");
  });

  it("sin clave, o con 31 o 33 bytes, no cifra y avisa sin mostrar la clave", () => {
    const short = Buffer.alloc(31, 1).toString("base64");
    const long = Buffer.alloc(33, 1).toString("base64");
    for (const env of [{}, { APP_ENCRYPTION_KEY: "" }, { APP_ENCRYPTION_KEY: short }, { APP_ENCRYPTION_KEY: long }, { APP_ENCRYPTION_KEY: "no es una clave" }]) {
      expect(isEncryptionConfigured(env)).toBe(false);
      let error: unknown;
      try {
        encryptSecret("texto", env);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(EncryptionKeyMissingError);
      expect((error as Error).message).toContain("Falta configurar APP_ENCRYPTION_KEY");
      if (env.APP_ENCRYPTION_KEY) expect((error as Error).message).not.toContain(env.APP_ENCRYPTION_KEY);
    }
    expect(isEncryptionConfigured(hexEnv)).toBe(true);
    expect(isEncryptionConfigured(b64Env)).toBe(true);
  });
});
