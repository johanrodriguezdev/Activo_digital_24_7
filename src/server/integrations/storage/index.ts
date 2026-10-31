import "server-only";
import path from "node:path";
import type { FileStorage } from "../types";
import { LocalFileStorage } from "./local";

/** Raíz de los archivos subidos: FILE_STORAGE_DIR o `<proyecto>/.local/uploads` (excluida de Git). */
export function fileStorageRoot(env: Record<string, string | undefined> = process.env): string {
  const configured = env.FILE_STORAGE_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".local", "uploads");
}

/** Adaptador de almacenamiento activo. Hoy solo existe el local; se lee la variable en cada llamada. */
export function getFileStorage(): FileStorage {
  return new LocalFileStorage(fileStorageRoot());
}
