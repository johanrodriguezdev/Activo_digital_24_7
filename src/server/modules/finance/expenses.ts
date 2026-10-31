import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { DataOrigin, ExpenseCategory } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, parseInput, ValidationError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { boolFromForm, currency, money, optionalDate, optionalId, requiredText } from "@/server/validation";

/**
 * Gastos registrados por una persona. Los marcados como estimación se muestran aparte y no
 * entran en el beneficio. El gasto de IA se mide en las ejecuciones de agentes (USD) y no se
 * duplica aquí salvo que la persona registre la factura real del proveedor.
 */

export const expenseInputSchema = z.object({
  category: z.enum(ExpenseCategory, { error: "Elige una categoría." }),
  description: requiredText(300, "Describe el gasto."),
  amount: money(),
  currency: currency.optional(),
  incurredAt: optionalDate,
  isEstimate: boolFromForm.default(false),
  productId: optionalId,
  campaignId: optionalId,
  dataOrigin: z.enum(DataOrigin).default("REAL"),
});

const FIELD = "Revisa los campos marcados.";

function assertHuman(ctx: TenantContext) {
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede registrar gastos.");
}

async function assertLinks(ctx: TenantContext, input: { productId: string | null; campaignId: string | null }) {
  if (input.productId && !(await db.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { id: true } }))) {
    throw new ValidationError(FIELD, { productId: ["Producto no encontrado."] });
  }
  if (input.campaignId && !(await db.campaign.findFirst({ where: { id: input.campaignId, organizationId: ctx.organizationId }, select: { id: true } }))) {
    throw new ValidationError(FIELD, { campaignId: ["Campaña no encontrada."] });
  }
}

function snapshot(e: { category: string; description: string; amount: { toFixed(n: number): string }; currency: string; isEstimate: boolean; incurredAt: Date }) {
  return { category: e.category, description: e.description, amount: e.amount.toFixed(2), currency: e.currency, isEstimate: e.isEstimate, incurredAt: e.incurredAt.toISOString() };
}

async function parseExpense(ctx: TenantContext, raw: unknown) {
  const input = parseInput(expenseInputSchema, raw);
  if (input.incurredAt && input.incurredAt.getTime() > Date.now() + 24 * 60 * 60 * 1000 && !input.isEstimate) {
    throw new ValidationError(FIELD, { incurredAt: ["Un gasto futuro solo puede registrarse como estimación."] });
  }
  await assertLinks(ctx, input);
  return input;
}

export async function createExpense(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = await parseExpense(ctx, raw);
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } });
  return db.$transaction(async (tx) => {
    const expense = await tx.expense.create({
      data: { ...input, currency: input.currency ?? org.currency, incurredAt: input.incurredAt ?? new Date(), organizationId: ctx.organizationId, createdById: ctx.userId },
    });
    await audit(ctx, { action: "expense.create", entityType: "Expense", entityId: expense.id, riskLevel: 1, metadata: snapshot(expense) }, tx);
    return expense;
  });
}

export async function updateExpense(ctx: TenantContext, expenseId: string, raw: unknown) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  const input = await parseExpense(ctx, raw);
  await db.$transaction(async (tx) => {
    const before = await tx.expense.findFirst({ where: { id: expenseId, organizationId: ctx.organizationId } });
    if (!before) throw new NotFoundError("El gasto");
    const after = await tx.expense.update({
      where: { id: expenseId },
      data: { ...input, currency: input.currency ?? before.currency, incurredAt: input.incurredAt ?? before.incurredAt },
    });
    await audit(ctx, { action: "expense.update", entityType: "Expense", entityId: expenseId, riskLevel: 1, metadata: { before: snapshot(before), after: snapshot(after) } }, tx);
  });
}

/** Elimina un gasto. Queda una copia de sus datos en el registro de auditoría. */
export async function deleteExpense(ctx: TenantContext, expenseId: string) {
  assertCan(ctx, "data:write");
  assertHuman(ctx);
  await db.$transaction(async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id: expenseId, organizationId: ctx.organizationId } });
    if (!expense) throw new NotFoundError("El gasto");
    await tx.expense.delete({ where: { id: expenseId } });
    await audit(ctx, { action: "expense.delete", entityType: "Expense", entityId: expenseId, riskLevel: 2, metadata: snapshot(expense) }, tx);
  });
}

export interface ExpenseFilters {
  category?: string;
  origin?: string;
  from?: Date | null;
  to?: Date | null;
}

export function expenseWhere(ctx: TenantContext, filters: ExpenseFilters = {}): Prisma.ExpenseWhereInput {
  const where: Prisma.ExpenseWhereInput = { organizationId: ctx.organizationId };
  const origin = z.enum(DataOrigin).safeParse(filters.origin);
  where.dataOrigin = origin.success ? origin.data : "REAL";
  const category = z.enum(ExpenseCategory).safeParse(filters.category);
  if (category.success) where.category = category.data;
  if (filters.from || filters.to) where.incurredAt = { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lt: filters.to } : {}) };
  return where;
}

export async function listExpenses(ctx: TenantContext, filters: ExpenseFilters = {}) {
  assertCan(ctx, "data:read");
  return db.expense.findMany({
    where: expenseWhere(ctx, filters),
    include: { product: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true } } },
    orderBy: [{ incurredAt: "desc" }, { id: "desc" }],
    take: 500,
  });
}

export async function getExpense(ctx: TenantContext, expenseId: string) {
  assertCan(ctx, "data:read");
  const expense = await db.expense.findFirst({ where: { id: expenseId, organizationId: ctx.organizationId } });
  if (!expense) throw new NotFoundError("El gasto");
  return expense;
}
