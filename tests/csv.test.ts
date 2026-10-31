import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { Decimal } from "@/lib/money";

describe("csvCell", () => {
  it("prefija con apóstrofo el texto que empieza como una fórmula (CA-41)", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+34 600")).toBe("'+34 600");
    expect(csvCell("-abc")).toBe("'-abc");
    expect(csvCell("@SUMA(A1)")).toBe("'@SUMA(A1)");
    expect(csvCell("\tcelda")).toBe("'\tcelda");
    // Empieza por retorno de carro: prefijo y, como contiene \r, también comillas.
    expect(csvCell("\rcelda")).toBe("\"'\rcelda\"");
  });

  it("escribe los números como números, también los negativos", () => {
    expect(csvCell(-1500)).toBe("-1500");
    expect(csvCell(new Decimal("-1500.50"))).toBe("-1500.5");
    expect(csvCell(new Decimal("100000.00"))).toBe("100000");
    expect(csvCell(3.5)).toBe("3.5");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("entrecomilla los valores con separador, comillas o saltos de línea y duplica las comillas", () => {
    expect(csvCell("Café; molido")).toBe('"Café; molido"');
    expect(csvCell('Taza "grande"')).toBe('"Taza ""grande"""');
    expect(csvCell("línea 1\nlínea 2")).toBe('"línea 1\nlínea 2"');
    expect(csvCell("sin especiales")).toBe("sin especiales");
  });

  it("deja vacíos los nulos", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
});

describe("toCsv", () => {
  it("usa BOM, separador «;» y CRLF", () => {
    const csv = toCsv(["id", "nombre", "precio"], [["a1", "=HYPERLINK()", new Decimal("10.50")], ["a2", null, -3]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.slice(1).split("\r\n")).toEqual(["id;nombre;precio", "a1;'=HYPERLINK();10.5", "a2;;-3", ""]);
  });

  it("permite omitir el BOM y cambiar el separador", () => {
    expect(toCsv(["a", "b"], [["1", "2"]], { bom: false, separator: "," })).toBe("a,b\r\n1,2\r\n");
  });
});
