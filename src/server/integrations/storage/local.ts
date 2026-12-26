import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStorage, StoredFile } from "../types";

/**
 * Claves admitidas: las genera siempre el servidor (`org/<id>/products/<id>/<uuid>.<ext>` y `org/<id>/media/<uuid>.<ext>`).
 * Segmentos alfanuméricos, UUID y extensión de la lista blanca: sin «..», barras invertidas ni rutas absolutas.
 */
const KEY_PATTERN = /^org\/[A-Za-z0-9]{1,64}\/(?:products\/[A-Za-z0-9]{1,64}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)|media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|mp4))$/;

export class StorageKeyError extends Error {
  constructor() {
    super("Clave de almacenamiento no válida.");
    this.name = "StorageKeyError";
  }
}

const isNodeError = (error: unknown, code: string) => error instanceof Error && (error as NodeJS.ErrnoException).code === code;

/** Almacenamiento en disco local. Los archivos quedan fuera de `public/` y se sirven por /api/archivos/<id>. */
export class LocalFileStorage implements FileStorage {
  readonly provider = "local";
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  /** Ruta absoluta confinada a la raíz. Doble defensa: expresión regular cerrada y `path.relative`. */
  resolve(key: string): string {
    if (!KEY_PATTERN.test(key)) throw new StorageKeyError();
    const resolved = path.resolve(this.root, ...key.split("/"));
    const relative = path.relative(this.root, resolved);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new StorageKeyError();
    return resolved;
  }

  async put(key: string, body: Uint8Array, contentType: string): Promise<StoredFile> {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    // «wx»: nunca sobrescribe un archivo existente.
    await writeFile(target, body, { flag: "wx" });
    return { key, contentType, size: body.byteLength };
  }

  async read(key: string): Promise<Uint8Array | null> {
    const target = this.resolve(key);
    try {
      return new Uint8Array(await readFile(target));
    } catch (error) {
      if (isNodeError(error, "ENOENT")) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const target = this.resolve(key);
    // force: true → borrar algo que ya no existe no es un error (idempotente).
    await rm(target, { force: true });
  }
}
