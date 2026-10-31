/** Iniciales para avatares: «Ana María Pérez» → «AP», «Café» → «CA», «Café en Casa (demo)» → «CD». Ignora signos como paréntesis. */
export function initials(text: string) {
  const parts = text.trim().split(/\s+/).map((part) => part.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
