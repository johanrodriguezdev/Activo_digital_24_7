import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalFileStorage, StorageKeyError } from "@/server/integrations/storage/local";
import { fileStorageRoot } from "@/server/integrations/storage";

const UUID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";
const VALID_KEY = `org/org1/products/prod1/${UUID}.png`;

let root: string;
let storage: LocalFileStorage;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "aros-storage-"));
  storage = new LocalFileStorage(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("LocalFileStorage (CA-22)", () => {
  it("guarda, lee y borra bajo la raíz sin sobrescribir", async () => {
    const body = new Uint8Array([1, 2, 3]);
    const stored = await storage.put(VALID_KEY, body, "image/png");
    expect(stored).toEqual({ key: VALID_KEY, contentType: "image/png", size: 3 });
    expect(await storage.read(VALID_KEY)).toEqual(body);
    await expect(storage.put(VALID_KEY, new Uint8Array([9]), "image/png")).rejects.toThrow();
    expect(await storage.read(VALID_KEY)).toEqual(body);
    await storage.delete(VALID_KEY);
    expect(await storage.read(VALID_KEY)).toBeNull();
    // Borrar dos veces no es un error.
    await expect(storage.delete(VALID_KEY)).resolves.toBeUndefined();
  });

  it("rechaza claves con recorrido de rutas, rutas absolutas o nombres que no genera el servidor", async () => {
    const bad = [
      "../x",
      "org/../../x",
      `org/org1/products/prod1/../../../${UUID}.png`,
      `org/org1/products/../../${UUID}.png`,
      `/etc/${UUID}.png`,
      `C:\\Windows\\${UUID}.png`,
      `org\\org1\\products\\prod1\\${UUID}.png`,
      "org/org1/products/prod1/foto.jpg",
      `org/org1/products/prod1/${UUID}.svg`,
      `org/org1/products/prod1/${UUID}.png\0.txt`,
      "",
    ];
    for (const key of bad) {
      expect(() => storage.resolve(key), key).toThrow(StorageKeyError);
      await expect(storage.put(key, new Uint8Array([1]), "image/png"), key).rejects.toThrow(StorageKeyError);
    }
    // Nada se escribió fuera (ni dentro) de la raíz.
    expect(await readdir(root)).not.toContain("x");
  });

  it("la ruta en disco no contiene el nombre original y queda dentro de la raíz", () => {
    const resolved = storage.resolve(VALID_KEY);
    expect(path.relative(root, resolved).split(path.sep)).toEqual(["org", "org1", "products", "prod1", `${UUID}.png`]);
  });

  it("usa FILE_STORAGE_DIR si existe y .local/uploads si no", () => {
    expect(fileStorageRoot({ FILE_STORAGE_DIR: root })).toBe(root);
    expect(fileStorageRoot({})).toBe(path.join(process.cwd(), ".local", "uploads"));
  });
});
