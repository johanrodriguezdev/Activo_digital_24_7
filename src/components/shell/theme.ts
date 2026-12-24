// Preferencia de tema de la app. Módulo compartido (sin "use client"): lo usan los layouts del
// servidor para pintar ya el tema elegido y el botón del cliente para guardarlo.

export const THEME_COOKIE = "aros-theme";

/** Valor válido de la cookie de tema, o undefined (seguir al sistema). */
export function parseTheme(value: string | undefined): "light" | "dark" | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}
