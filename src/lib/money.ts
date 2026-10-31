// Aritmética monetaria exacta (decimal.js vía Prisma). Nunca usar float para importes.
import { Prisma } from "@/generated/prisma/browser";

export const Decimal = Prisma.Decimal;
export type Decimal = InstanceType<typeof Prisma.Decimal>;

export type DecimalInput = Decimal | number | string | { toString(): string } | null | undefined;

export function dec(value: DecimalInput): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  if (value instanceof Decimal) return value;
  return new Decimal(typeof value === "number" ? value : value.toString());
}

export function sum(values: DecimalInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(dec(v)), new Decimal(0));
}

/** Redondeo a 2 decimales (half-up), como se almacena en la base de datos. */
export function round2(value: DecimalInput): Decimal {
  return dec(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Cociente seguro: devuelve null si el divisor es 0 (no se inventan ratios). */
export function ratio(numerator: DecimalInput, denominator: DecimalInput): number | null {
  const d = dec(denominator);
  if (d.isZero()) return null;
  return dec(numerator).div(d).toNumber();
}
