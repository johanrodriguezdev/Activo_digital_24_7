// Afirmaciones sensibles de salud y finanzas. Solo las usan el `check` del copywriter (que reintenta) y los
// avisos deterministas del revisor: NO forman parte de CLAIM_PATTERNS (guards.ts) para no bloquear la
// publicación de páginas que ya existen. Expresiones acotadas y con límites de letra para evitar falsos
// positivos («se trata de», «procura», «segura», «tratamiento de datos»).

export const SENSITIVE_PATTERNS: { label: string; kind: "salud" | "finanzas"; pattern: RegExp }[] = [
  { label: "cura", kind: "salud", pattern: /(?<!\p{L})cur(?:a|ar|ará|an)(?!\p{L})/iu },
  { label: "tratamiento", kind: "salud", pattern: /(?<!\p{L})tratamiento(?!\p{L})(?!\s+de\s+(?:tus\s+|los\s+|sus\s+|mis\s+)?datos)/iu },
  { label: "sustituye al médico", kind: "salud", pattern: /sustituye\s+a(?:l)?\s+(?:tu\s+)?m[eé]dico/iu },
  { label: "ingresos garantizados", kind: "finanzas", pattern: /ingresos\s+garantizados/iu },
  { label: "rentabilidad garantizada", kind: "finanzas", pattern: /rentabilidad\s+garantizada/iu },
  { label: "ganancia prometida", kind: "finanzas", pattern: /(?<!\p{L})gana(?:r[aá]s)?\s+[\d$][\d.,\s]*\S*\s+(?:al|por)\s+(?:mes|d[ií]a)/iu },
];

function message(kind: "salud" | "finanzas", label: string): string {
  return kind === "salud"
    ? `El texto promete curar o tratar («${label}»): no digas que el producto cura, trata ni sustituye a un profesional.`
    : `El texto promete ingresos («${label}»): no prometas ingresos, ganancias ni rentabilidad.`;
}

/** Mensajes (en español, sin duplicados) de las afirmaciones sensibles encontradas en los textos. */
export function findSensitiveClaims(texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    for (const { label, kind, pattern } of SENSITIVE_PATTERNS) {
      if (pattern.test(text)) found.add(message(kind, label));
    }
  }
  return [...found];
}
