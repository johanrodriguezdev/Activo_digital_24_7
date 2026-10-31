import "server-only";
import { z } from "zod";
import type { Consent, Prisma } from "@/generated/prisma/client";
import { ConsentPurpose, ContactSource, DataOrigin } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { optionalId, optionalText, requiredText } from "@/server/validation";

/**
 * Contactos, empresas y consentimientos. La deduplicación usa email y teléfono normalizados,
 * únicos por organización. Los consentimientos son un historial: el vigente es el último registrado
 * para cada finalidad. No hay importación masiva ni extracción de datos de terceros.
 */

export function normalizeEmail(email: string | null | undefined): string | null {
  const value = email?.trim().toLowerCase();
  return value ? value : null;
}

/** Deja solo dígitos (con «+» inicial si lo había). Menos de 7 dígitos no se considera un teléfono válido. */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return phone.trim().startsWith("+") ? `+${digits}` : digits;
}

const phoneField = optionalText(40).refine((v) => v === null || normalizePhone(v) !== null, "Teléfono no válido (mínimo 7 dígitos).");
const emailField = optionalText(320).refine((v) => v === null || z.email().safeParse(v).success, "Email no válido.");

export const contactInputSchema = z.object({
  firstName: requiredText(100, "Escribe el nombre."),
  lastName: optionalText(100),
  email: emailField,
  phone: phoneField,
  companyName: optionalText(200),
  source: z.enum(ContactSource, { error: "Indica el origen del contacto." }).default("MANUAL"),
  sourceDetail: optionalText(300),
  ownerId: optionalId,
  notes: optionalText(4000),
  dataOrigin: z.enum(DataOrigin).default("REAL"),
});

export const consentInputSchema = z.object({
  purpose: z.enum(ConsentPurpose, { error: "Elige la finalidad." }),
  granted: z.enum(["true", "false"], { error: "Indica si lo concede o lo deniega." }).transform((v) => v === "true"),
  source: requiredText(300, "Indica cómo se obtuvo (formulario, conversación, llamada registrada…)."),
});

export interface DuplicateMatch {
  id: string;
  name: string;
  matchedBy: ("email" | "phone")[];
}

export function contactName(c: { firstName: string; lastName: string | null }) {
  return [c.firstName, c.lastName].filter(Boolean).join(" ");
}

/** Contactos de la organización con el mismo email o teléfono normalizado. */
export async function findDuplicates(ctx: TenantContext, data: { email?: string | null; phone?: string | null }, exceptId?: string): Promise<DuplicateMatch[]> {
  assertCan(ctx, "data:read");
  const email = normalizeEmail(data.email);
  const phone = normalizePhone(data.phone);
  const or: Prisma.ContactWhereInput[] = [];
  if (email) or.push({ emailNormalized: email });
  if (phone) or.push({ phoneNormalized: phone });
  if (or.length === 0) return [];
  const rows = await db.contact.findMany({
    where: { organizationId: ctx.organizationId, OR: or, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true, firstName: true, lastName: true, emailNormalized: true, phoneNormalized: true },
    take: 5,
  });
  return rows.map((r) => ({
    id: r.id,
    name: contactName(r),
    matchedBy: [...(email && r.emailNormalized === email ? ["email" as const] : []), ...(phone && r.phoneNormalized === phone ? ["phone" as const] : [])],
  }));
}

function duplicateError(matches: DuplicateMatch[]) {
  const fieldErrors: Record<string, string[]> = {};
  for (const m of matches) {
    for (const field of m.matchedBy) (fieldErrors[field] ??= []).push(`Ya existe el contacto «${m.name}» con este ${field === "email" ? "email" : "teléfono"}.`);
  }
  return new ValidationError("Posible duplicado: revisa el contacto existente o fusiona los registros.", fieldErrors);
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

async function assertMember(ctx: TenantContext, userId: string | null, field: string) {
  if (!userId) return;
  const member = await db.membership.findFirst({ where: { organizationId: ctx.organizationId, userId }, select: { id: true } });
  if (!member) throw new ValidationError("Revisa los campos marcados.", { [field]: ["Debe ser un miembro de la organización."] });
}

async function companyIdFor(ctx: TenantContext, name: string | null, tx: Tx): Promise<string | null> {
  if (!name) return null;
  const existing = await tx.company.findFirst({ where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (existing) return existing.id;
  const company = await tx.company.create({ data: { organizationId: ctx.organizationId, name } });
  await audit(ctx, { action: "company.create", entityType: "Company", entityId: company.id, riskLevel: 1 }, tx);
  return company.id;
}

function contactData(input: z.infer<typeof contactInputSchema>) {
  return {
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email,
    emailNormalized: normalizeEmail(input.email),
    phone: input.phone,
    phoneNormalized: normalizePhone(input.phone),
    source: input.source,
    sourceDetail: input.sourceDetail,
    ownerId: input.ownerId,
    notes: input.notes,
    dataOrigin: input.dataOrigin,
  };
}

export async function createContact(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(contactInputSchema, raw);
  await assertMember(ctx, input.ownerId, "ownerId");
  const duplicates = await findDuplicates(ctx, input);
  if (duplicates.length) throw duplicateError(duplicates);
  try {
    return await db.$transaction(async (tx) => {
      const companyId = await companyIdFor(ctx, input.companyName, tx);
      const contact = await tx.contact.create({ data: { organizationId: ctx.organizationId, companyId, ...contactData(input) } });
      await audit(ctx, { action: "contact.create", entityType: "Contact", entityId: contact.id, riskLevel: 1, metadata: { source: input.source, dataOrigin: input.dataOrigin } }, tx);
      return contact;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateError(await findDuplicates(ctx, input));
    throw error;
  }
}

export async function updateContact(ctx: TenantContext, contactId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  const input = parseInput(contactInputSchema, raw);
  await getContactRow(ctx, contactId);
  await assertMember(ctx, input.ownerId, "ownerId");
  const duplicates = await findDuplicates(ctx, input, contactId);
  if (duplicates.length) throw duplicateError(duplicates);
  try {
    await db.$transaction(async (tx) => {
      const companyId = await companyIdFor(ctx, input.companyName, tx);
      await tx.contact.update({ where: { id: contactId }, data: { companyId, ...contactData(input) } });
      await audit(ctx, { action: "contact.update", entityType: "Contact", entityId: contactId, riskLevel: 1 }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicateError(await findDuplicates(ctx, input, contactId));
    throw error;
  }
}

async function getContactRow(ctx: TenantContext, contactId: string, client: Tx = db) {
  const contact = await client.contact.findFirst({ where: { id: contactId, organizationId: ctx.organizationId } });
  if (!contact) throw new NotFoundError("El contacto");
  return contact;
}

export interface ContactFilters {
  q?: string;
  companyId?: string;
  origin?: string;
  ownerId?: string;
}

export async function listContacts(ctx: TenantContext, filters: ContactFilters = {}) {
  assertCan(ctx, "data:read");
  const where: Prisma.ContactWhereInput = { organizationId: ctx.organizationId };
  const q = filters.q?.trim().slice(0, 100);
  if (q) {
    // Búsqueda parcial de teléfono: basta con 4 dígitos consecutivos.
    const digits = /^[\d\s()+-]+$/.test(q) ? q.replace(/\D/g, "") : "";
    where.OR = [
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { emailNormalized: { contains: q.toLowerCase() } },
      { company: { name: { contains: q, mode: "insensitive" } } },
      ...(digits.length >= 4 ? [{ phoneNormalized: { contains: digits } }] : []),
    ];
  }
  if (filters.companyId) where.companyId = filters.companyId;
  if (filters.ownerId) where.ownerId = filters.ownerId;
  const origin = z.enum(DataOrigin).safeParse(filters.origin);
  if (origin.success) where.dataOrigin = origin.data;
  return db.contact.findMany({
    where,
    include: { company: { select: { id: true, name: true } }, _count: { select: { leads: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

const contactInclude = {
  company: true,
  consents: { orderBy: { recordedAt: "desc" } },
  leads: { orderBy: { updatedAt: "desc" }, include: { offer: { select: { name: true } } } },
  interactions: { orderBy: { occurredAt: "desc" }, take: 50 },
  crmTasks: { orderBy: [{ status: "asc" }, { dueAt: "asc" }], take: 50 },
} satisfies Prisma.ContactInclude;

export type ContactDetail = Prisma.ContactGetPayload<{ include: typeof contactInclude }>;

export async function getContact(ctx: TenantContext, contactId: string): Promise<ContactDetail> {
  assertCan(ctx, "data:read");
  const contact = await db.contact.findFirst({ where: { id: contactId, organizationId: ctx.organizationId }, include: contactInclude });
  if (!contact) throw new NotFoundError("El contacto");
  return contact;
}

export async function listContactOptions(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.contact.findMany({
    where: { organizationId: ctx.organizationId },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: { firstName: "asc" },
    take: 500,
  });
}

export async function listCompanies(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.company.findMany({
    where: { organizationId: ctx.organizationId },
    include: { _count: { select: { contacts: true } } },
    orderBy: { name: "asc" },
    take: 500,
  });
}

/* Consentimientos */

/** Consentimiento vigente por finalidad: el último registro (concedido o denegado) que no esté revocado. */
export function currentConsents(consents: Pick<Consent, "purpose" | "granted" | "recordedAt" | "revokedAt">[]) {
  const map = new Map<ConsentPurpose, boolean>();
  const sorted = [...consents].sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime());
  for (const c of sorted) {
    if (map.has(c.purpose)) continue;
    map.set(c.purpose, c.granted && c.revokedAt === null);
  }
  return map;
}

/**
 * Canales de seguimiento comercial permitidos: requieren consentimiento de contacto comercial vigente
 * y el dato correspondiente (email o teléfono).
 */
export function allowedSalesChannels(contact: { email: string | null; phone: string | null }, consents: Parameters<typeof currentConsents>[0]) {
  const current = currentConsents(consents);
  if (!current.get("SALES_CONTACT")) return [] as ("EMAIL" | "WHATSAPP" | "CALL")[];
  const channels: ("EMAIL" | "WHATSAPP" | "CALL")[] = [];
  if (contact.email) channels.push("EMAIL");
  if (contact.phone) channels.push("WHATSAPP", "CALL");
  return channels;
}

/** Registra un consentimiento (o su denegación). Solo personas: un agente no puede otorgar consentimientos. */
export async function recordConsent(ctx: TenantContext, contactId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede registrar consentimientos.");
  const input = parseInput(consentInputSchema, raw);
  return db.$transaction(async (tx) => {
    await getContactRow(ctx, contactId, tx);
    // Un nuevo registro sustituye a los anteriores de la misma finalidad.
    await tx.consent.updateMany({ where: { contactId, organizationId: ctx.organizationId, purpose: input.purpose, revokedAt: null }, data: { revokedAt: new Date() } });
    const consent = await tx.consent.create({
      data: { organizationId: ctx.organizationId, contactId, purpose: input.purpose, granted: input.granted, source: input.source, recordedById: ctx.userId },
    });
    await audit(ctx, { action: input.granted ? "consent.grant" : "consent.deny", entityType: "Contact", entityId: contactId, riskLevel: 1, metadata: { purpose: input.purpose } }, tx);
    return consent;
  });
}

/* Fusión de duplicados */

/**
 * Fusiona `dropId` en `keepId`: mueve prospectos, interacciones, tareas, consentimientos, conversaciones,
 * pedidos y eventos; completa email/teléfono/empresa vacíos y elimina el duplicado. Solo personas.
 * El registro eliminado queda resumido en la auditoría.
 */
export async function mergeContacts(ctx: TenantContext, keepId: string, dropId: string) {
  assertCan(ctx, "data:write");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede fusionar contactos.");
  if (keepId === dropId) throw new PolicyError("Elige dos contactos distintos.");
  await db.$transaction(async (tx) => {
    const keep = await getContactRow(ctx, keepId, tx);
    const drop = await getContactRow(ctx, dropId, tx);
    const where = { contactId: dropId, organizationId: ctx.organizationId };
    const data = { contactId: keepId };
    await tx.lead.updateMany({ where, data });
    await tx.interaction.updateMany({ where, data });
    await tx.crmTask.updateMany({ where, data });
    await tx.consent.updateMany({ where, data });
    await tx.conversation.updateMany({ where, data });
    await tx.order.updateMany({ where, data });
    await tx.analyticsEvent.updateMany({ where, data });
    // Primero se elimina el duplicado para liberar email/teléfono únicos.
    await tx.contact.delete({ where: { id: dropId } });
    await tx.contact.update({
      where: { id: keepId },
      data: {
        email: keep.email ?? drop.email,
        emailNormalized: keep.emailNormalized ?? drop.emailNormalized,
        phone: keep.phone ?? drop.phone,
        phoneNormalized: keep.phoneNormalized ?? drop.phoneNormalized,
        companyId: keep.companyId ?? drop.companyId,
        lastName: keep.lastName ?? drop.lastName,
        notes: [keep.notes, drop.notes ? `Notas fusionadas: ${drop.notes}` : null].filter(Boolean).join("\n\n").slice(0, 4000) || null,
      },
    });
    await audit(ctx, {
      action: "contact.merge",
      entityType: "Contact",
      entityId: keepId,
      riskLevel: 2,
      metadata: { mergedId: dropId, mergedName: contactName(drop), mergedSource: drop.source, mergedCreatedAt: drop.createdAt.toISOString() },
    }, tx);
  });
}
