// Fechas de calendario (YYYY-MM-DD) interpretadas en la zona horaria de la organización.

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Diferencia (ms) entre la hora local de `timeZone` y UTC en el instante dado. */
function zoneOffset(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - instant;
}

/** Instante UTC de las 00:00 del día `ymd` en `timeZone`. null si la fecha no es válida. */
export function zonedDayStart(ymd: string | undefined, timeZone: string): Date | null {
  const m = ymd ? YMD.exec(ymd) : null;
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(guess) || new Date(guess).getUTCDate() !== Number(m[3])) return null;
  // Dos pasadas para cubrir cambios de horario de verano.
  const first = guess - zoneOffset(guess, timeZone);
  return new Date(guess - zoneOffset(first, timeZone));
}

/** Fecha de calendario (YYYY-MM-DD) de un instante en `timeZone`. */
export function zonedYmd(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

export interface DateRange {
  from: Date | null;
  /** Exclusivo: inicio del día siguiente a «hasta». */
  to: Date | null;
  fromYmd?: string;
  toYmd?: string;
}

/** Rango [desde, hasta] inclusivo en días de calendario locales. */
export function dateRange(fromYmd: string | undefined, toYmd: string | undefined, timeZone: string): DateRange {
  const from = zonedDayStart(fromYmd, timeZone);
  const toStart = zonedDayStart(toYmd, timeZone);
  return {
    from,
    to: toStart && toYmd ? zonedDayStart(addDays(toYmd, 1), timeZone) : null,
    fromYmd: from ? fromYmd : undefined,
    toYmd: toStart ? toYmd : undefined,
  };
}

/** Mes natural actual en `timeZone` como rango YYYY-MM-DD. */
export function currentMonth(now: Date, timeZone: string): { fromYmd: string; toYmd: string } {
  const today = zonedYmd(now, timeZone);
  const [y, m] = today.split("-").map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return { fromYmd: `${today.slice(0, 7)}-01`, toYmd: `${today.slice(0, 7)}-${String(last).padStart(2, "0")}` };
}
