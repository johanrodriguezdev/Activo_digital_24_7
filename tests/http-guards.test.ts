import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/errors";
import { assertBodyLimit, assertSameOriginMutation, errorResponse, HttpError, MAX_UPLOAD_REQUEST_BYTES } from "@/server/http";

const URL_BASE = "http://localhost:3000/api/productos/p1/imagenes";

function request(headers: Record<string, string>) {
  return new Request(URL_BASE, { method: "POST", headers });
}

function statusOf(fn: () => void): number | null {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
}

function without(headers: Record<string, string>, name: string) {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name));
}

const valid = { origin: "http://localhost:3000", host: "localhost:3000", "sec-fetch-site": "same-origin", "x-aros-upload": "1" };

describe("assertSameOriginMutation", () => {
  it("acepta una petición del mismo origen con la cabecera propia", () => {
    expect(statusOf(() => assertSameOriginMutation(request(valid)))).toBeNull();
  });

  it("acepta navegadores que no envían Sec-Fetch-Site", () => {
    expect(statusOf(() => assertSameOriginMutation(request(without(valid, "sec-fetch-site"))))).toBeNull();
  });

  it("usa x-forwarded-host cuando existe (proxy inverso)", () => {
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, origin: "https://app.ejemplo.com", host: "127.0.0.1:3000", "x-forwarded-host": "app.ejemplo.com" })))).toBeNull();
  });

  it("rechaza sin Origin, con otro host, con Sec-Fetch-Site ajeno o sin la cabecera propia", () => {
    expect(statusOf(() => assertSameOriginMutation(request(without(valid, "origin"))))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, origin: "https://atacante.example" })))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, origin: "null" })))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, "sec-fetch-site": "cross-site" })))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, "sec-fetch-site": "same-site" })))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request(without(valid, "x-aros-upload"))))).toBe(403);
    expect(statusOf(() => assertSameOriginMutation(request({ ...valid, "x-aros-upload": "0" })))).toBe(403);
  });
});

describe("assertBodyLimit", () => {
  const multipart = "multipart/form-data; boundary=abc";

  it("acepta un cuerpo multipart dentro del límite", () => {
    expect(statusOf(() => assertBodyLimit(request({ "content-length": "1024", "content-type": multipart }), MAX_UPLOAD_REQUEST_BYTES))).toBeNull();
    expect(statusOf(() => assertBodyLimit(request({ "content-length": String(MAX_UPLOAD_REQUEST_BYTES), "content-type": multipart }), MAX_UPLOAD_REQUEST_BYTES))).toBeNull();
  });

  it("responde 411 sin Content-Length o con un valor no numérico", () => {
    expect(statusOf(() => assertBodyLimit(request({ "content-type": multipart }), 100))).toBe(411);
    expect(statusOf(() => assertBodyLimit(request({ "content-length": "-1", "content-type": multipart }), 100))).toBe(411);
  });

  it("responde 413 si supera el límite y 415 si no es multipart", () => {
    expect(statusOf(() => assertBodyLimit(request({ "content-length": String(MAX_UPLOAD_REQUEST_BYTES + 1), "content-type": multipart }), MAX_UPLOAD_REQUEST_BYTES))).toBe(413);
    expect(statusOf(() => assertBodyLimit(request({ "content-length": "10", "content-type": "application/json" }), 100))).toBe(415);
  });
});

describe("errorResponse", () => {
  it("traduce errores de negocio y oculta los inesperados", async () => {
    const validation = errorResponse(new ValidationError("Revisa los campos.", { file: ["El archivo está vacío."] }));
    expect(validation.status).toBe(400);
    expect(await validation.json()).toMatchObject({ ok: false, fieldErrors: { file: ["El archivo está vacío."] } });
    const original = console.error;
    console.error = () => {};
    try {
      const unexpected = errorResponse(new Error("detalle interno"));
      expect(unexpected.status).toBe(500);
      expect(JSON.stringify(await unexpected.json())).not.toContain("detalle interno");
    } finally {
      console.error = original;
    }
  });
});
