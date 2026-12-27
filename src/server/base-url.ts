import "server-only";

// Sin dependencias de Next: también lo cargan los procesos en segundo plano.
/** URL base pública de la aplicación (para enlaces con UTM). Configurable con BETTER_AUTH_URL. */
export function appBaseUrl(): string {
  const url = process.env.BETTER_AUTH_URL;
  return url && /^https?:\/\//.test(url) ? url.replace(/\/+$/, "") : "http://localhost:3000";
}
