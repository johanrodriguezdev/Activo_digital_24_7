// Generación de CSV para Excel en configuración regional española: separador «;», BOM UTF-8 y
// decimales con punto. Puro y sin dependencias.

/**
 * Valor de una celda. Los números (number o Decimal) se escriben como números, también los
 * negativos. El texto que empieza por = + - @ tabulador o retorno de carro se prefija con «'»
 * para que la hoja de cálculo no lo interprete como fórmula.
 */
export type CsvValue = string | number | { toFixed(): string } | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[;"\r\n]/;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (typeof value === "number") {
    text = Number.isFinite(value) ? String(value) : "";
  } else if (typeof value === "string") {
    text = FORMULA_START.test(value) ? `'${value}` : value;
  } else {
    // Decimal: toFixed() sin argumentos evita la notación exponencial.
    text = value.toFixed();
  }
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface CsvOptions {
  separator?: string;
  bom?: boolean;
}

/** Tabla completa con cabecera. Las líneas se separan con CRLF, como espera Excel. */
export function toCsv(header: string[], rows: CsvValue[][], { separator = ";", bom = true }: CsvOptions = {}): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(separator));
  return `${bom ? "﻿" : ""}${lines.join("\r\n")}\r\n`;
}
