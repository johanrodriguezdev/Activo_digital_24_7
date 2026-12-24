import { describe, expect, it } from "vitest";
import {
  createDropiCatalogProvider,
  dropiCatalogUrl,
  DROPI_USER_AGENT,
  dropiConfigFromEnv,
  dropiRawRequest,
  DropiError,
  type DropiConfig,
} from "@/server/modules/catalog/dropi-client";
import { sanitizeRaw } from "@/server/modules/catalog/redact";

// Ninguna prueba llama a Dropi: el cliente recibe un `fetch` falso (CA-34).

const TOKEN = "token-de-prueba-0000-abcd";
const cfg = (authHeader: DropiConfig["authHeader"] = "INTEGRATION_KEY"): DropiConfig => ({ baseUrl: new URL("https://api.dropi.co"), token: TOKEN, authHeader });
const noSleep = async () => undefined;

interface Call {
  url: string;
  init: RequestInit;
}

function fakeFetch(responses: (() => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)]!;
    return next();
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const status = (code: number) => () => new Response("{}", { status: code });

describe("cliente Dropi (contrato no verificado)", () => {
  it("CA-6: envía la cabecera según el modo, un User-Agent propio y solo usa GET", async () => {
    const a = fakeFetch([json({ objects: [] })]);
    await dropiRawRequest(cfg("INTEGRATION_KEY"), { page: "1" }, { fetch: a.fn, sleep: noSleep });
    const headersA = a.calls[0]!.init.headers as Record<string, string>;
    expect(headersA["dropi-integration-key"]).toBe(TOKEN);
    expect(headersA.Authorization).toBeUndefined();
    expect(headersA["User-Agent"]).toBe(DROPI_USER_AGENT);
    expect(a.calls[0]!.init.method).toBe("GET");
    expect(a.calls[0]!.init.redirect).toBe("error");

    const b = fakeFetch([json({ objects: [] })]);
    await dropiRawRequest(cfg("BEARER"), {}, { fetch: b.fn, sleep: noSleep });
    const headersB = b.calls[0]!.init.headers as Record<string, string>;
    expect(headersB.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(headersB["dropi-integration-key"]).toBeUndefined();
    expect(headersB["User-Agent"]).toMatch(/^AIRevenueOS\//);
    expect(b.calls[0]!.init.method).toBe("GET");
  });

  it("CA-6: reintenta como máximo 2 veces ante 5xx o 429 y nunca ante 400, 401 o 403", async () => {
    const ok = fakeFetch([status(503), status(503), json({ objects: [] })]);
    expect((await dropiRawRequest(cfg(), {}, { fetch: ok.fn, sleep: noSleep })).status).toBe(200);
    expect(ok.calls).toHaveLength(3);

    const down = fakeFetch([status(503)]);
    expect((await dropiRawRequest(cfg(), {}, { fetch: down.fn, sleep: noSleep })).status).toBe(503);
    expect(down.calls).toHaveLength(3);

    const limited = fakeFetch([status(429), json({ objects: [] })]);
    expect((await dropiRawRequest(cfg(), {}, { fetch: limited.fn, sleep: noSleep })).status).toBe(200);
    expect(limited.calls).toHaveLength(2);

    for (const code of [400, 401, 403]) {
      const once = fakeFetch([status(code)]);
      expect((await dropiRawRequest(cfg(), {}, { fetch: once.fn, sleep: noSleep })).status).toBe(code);
      expect(once.calls).toHaveLength(1);
    }

    const network = fakeFetch([() => Promise.reject(new TypeError("fetch failed"))]);
    await expect(dropiRawRequest(cfg(), {}, { fetch: network.fn, sleep: noSleep })).rejects.toBeInstanceOf(DropiError);
    expect(network.calls).toHaveLength(3);
  });

  it("CA-6: aborta al llegar al timeout sin reintentar", async () => {
    const hanging = fakeFetch([
      () => new Promise<Response>(() => undefined),
    ]);
    // El fetch falso respeta la señal como lo haría el real.
    const respectful = (async (input: RequestInfo | URL, init?: RequestInit) => {
      void hanging.fn(input, init);
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    }) as typeof fetch;
    const error = await dropiRawRequest(cfg(), {}, { fetch: respectful, sleep: noSleep, timeoutMs: 30 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DropiError);
    expect((error as DropiError).kind).toBe("timeout");
    expect((error as Error).message).toBe("Dropi no respondió a tiempo");
    expect(hanging.calls).toHaveLength(1);
  });

  it("valida con Zod: cuenta los inválidos, descarta imágenes http y sanea `raw`", async () => {
    const page = {
      objects: [
        {
          id: 101,
          name: "Producto válido",
          sale_price: "12000",
          suggested_price: 39900,
          stock: "15",
          categories: [{ name: "Hogar" }],
          gallery: [{ url: "https://cdn.dropi.co/a.jpg" }, { url: "http://inseguro.example/b.jpg" }, "https://cdn.dropi.co/c.jpg"],
          user: { store_name: "Bodega Norte", email: "persona@example.com" },
          telefono: "3000000000",
        },
        { name: "Sin id" },
        { id: 102, name: "" },
      ],
    };
    const f = fakeFetch([json(page)]);
    const result = await createDropiCatalogProvider(cfg(), { fetch: f.fn, sleep: noSleep }).listProducts({ maxItems: 10 }, new AbortController().signal);
    expect(result.skippedInvalid).toBe(2);
    expect(result.items).toHaveLength(1);
    const item = result.items[0]!;
    expect(item).toMatchObject({ externalId: "101", name: "Producto válido", stock: 15, category: "Hogar", supplierName: "Bodega Norte" });
    expect(item.supplierCost?.toFixed(2)).toBe("12000.00");
    expect(item.suggestedPrice?.toFixed(2)).toBe("39900.00");
    expect(item.imageUrls).toEqual(["https://cdn.dropi.co/a.jpg", "https://cdn.dropi.co/c.jpg"]);
    const raw = JSON.stringify(item.raw);
    expect(raw).not.toContain("persona@example.com");
    expect(raw).not.toContain("3000000000");
    expect(f.calls[0]!.url).toContain("pageSize=10");
  });

  it("errores con mensajes de la lista cerrada: 401 → credencial rechazada; formato inesperado", async () => {
    const auth = fakeFetch([status(401)]);
    await expect(createDropiCatalogProvider(cfg(), { fetch: auth.fn, sleep: noSleep }).listProducts({ maxItems: 1 }, new AbortController().signal)).rejects.toThrow("Credencial rechazada (401/403)");
    const odd = fakeFetch([json({ hola: "mundo" })]);
    await expect(createDropiCatalogProvider(cfg(), { fetch: odd.fn, sleep: noSleep }).listProducts({ maxItems: 1 }, new AbortController().signal)).rejects.toThrow("Respuesta con formato inesperado");
  });

  it("sanitizeRaw elimina email, teléfono y propietario, y recorta cadenas", () => {
    const raw = sanitizeRaw({ name: "x", email: "a@b.co", telefono: "1", owner: { name: "y" }, nested: { phone: "2", ok: "z".repeat(600) } });
    expect(raw).toEqual({ name: "x", nested: { ok: `${"z".repeat(500)}…` } });
  });

  it("D-6: sanitizeRaw elimina claves personales en español sin distinguir mayúsculas ni tildes", () => {
    const raw = sanitizeRaw({
      name: "x",
      correo: "a@b.co",
      Email: "a@b.co",
      celular: "1",
      Teléfono: "2",
      telefono_fijo: "3",
      WhatsApp: "4",
      Dirección: "calle",
      direccion_envio: "calle",
      Cédula: "5",
      cedula: "6",
      documento: "7",
      nombre_cliente: "Ana",
      nombreCliente: "Ana",
      contacto: { nombre: "Ana" },
      NIT: "9",
      unit_price: 10,
      hotel: "sí",
      nested: { CELULAR: "8", ok: "z" },
    });
    expect(raw).toEqual({ name: "x", unit_price: 10, hotel: "sí", nested: { ok: "z" } });
  });

  it("D-4: la URL del catálogo conserva la ruta de DROPI_API_BASE_URL", async () => {
    expect(dropiCatalogUrl(new URL("https://api.dropi.co/api")).href).toBe("https://api.dropi.co/api/integrations/products");
    expect(dropiCatalogUrl(new URL("https://api.dropi.co/api/")).href).toBe("https://api.dropi.co/api/integrations/products");
    expect(dropiCatalogUrl(new URL("https://api.dropi.co")).href).toBe("https://api.dropi.co/integrations/products");
    const f = fakeFetch([json({ objects: [] })]);
    const base = dropiConfigFromEnv({ DROPI_API_BASE_URL: "https://api.dropi.co/api" }).baseUrl;
    await dropiRawRequest({ ...cfg(), baseUrl: base }, { page: "1" }, { fetch: f.fn, sleep: noSleep });
    expect(f.calls[0]!.url).toBe("https://api.dropi.co/api/integrations/products?page=1");
  });

  it("CA-7: la URL base debe ser https y de dropi.co", () => {
    for (const url of ["http://api.dropi.co", "https://evildropi.co", "https://dropi.co.evil.com", "https://user:pass@api.dropi.co", "no-es-url"]) {
      expect(() => dropiConfigFromEnv({ DROPI_API_BASE_URL: url })).toThrow(DropiError);
    }
    expect(() => dropiConfigFromEnv({})).toThrow("Falta configurar DROPI_API_BASE_URL");
    expect(dropiConfigFromEnv({ DROPI_API_BASE_URL: "https://api.dropi.co" }).baseUrl.hostname).toBe("api.dropi.co");
    expect(dropiConfigFromEnv({ DROPI_API_BASE_URL: "https://dropi.co" }).defaultAuthHeader).toBe("INTEGRATION_KEY");
    expect(dropiConfigFromEnv({ DROPI_API_BASE_URL: "https://dropi.co", DROPI_AUTH_HEADER: "bearer" }).defaultAuthHeader).toBe("BEARER");
  });
});
