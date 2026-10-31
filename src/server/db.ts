import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaModels?: string };
// Modelos del cliente generado. En desarrollo el cliente vive en globalThis entre recargas: si
// `prisma generate` añadió modelos, el guardado es el anterior (sin los delegados nuevos) y se recrea.
const MODELS = Object.values(Prisma.ModelName).join(",");

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL no está configurada. Revisa el archivo .env (ver docs/LOCAL_SETUP.md).");
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

const cached = globalForPrisma.prismaModels === MODELS ? globalForPrisma.prisma : undefined;
if (!cached && globalForPrisma.prisma) void globalForPrisma.prisma.$disconnect().catch(() => undefined);

export const db = cached ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.prismaModels = MODELS;
}

export type Db = typeof db;
/** Cliente dentro de una transacción interactiva. */
export type Tx = Omit<Db, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
