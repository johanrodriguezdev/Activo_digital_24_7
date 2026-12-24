import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { ContentStatus, ProductType } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { NotFoundError, parseInput } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { id } from "@/server/validation";
import {
  followupChannels,
  storedEstimatesSchema,
  storedMessagesSchema,
  type FollowupEstimate,
  type FollowupMessage,
} from "./schema";

/**
 * Secuencias de seguimiento posventa (borradores). Solo las crea el paso «Seguimiento» del flujo «Crear
 * embudo con IA»: no hay escritura fuera del flujo. La aplicación no envía estos mensajes. Un envío futuro
 * exigirá un consentimiento concedido y no revocado del canal, la acción `followup.send` (riesgo 3) y, en el
 * modo dueño único, el interruptor «enviar» (véase docs/SECURITY_MODEL.md).
 */

export interface FlowSequenceDraft {
  productId: string;
  offerId: string | null;
  flowId: string | null;
  productType: ProductType;
  /** Pago contra entrega efectivo (cashOnDeliveryFor), calculado por quien llama. */
  cashOnDelivery: boolean;
}

export interface FollowUpSequenceView {
  id: string;
  productId: string;
  offerId: string | null;
  flowId: string | null;
  status: ContentStatus;
  productType: ProductType;
  cashOnDelivery: boolean;
  simulated: boolean;
  agentRunId: string | null;
  createdAt: Date;
  /** null si el JSON guardado no valida: la pantalla muestra «Secuencia no disponible» sin romperse. */
  messages: FollowupMessage[] | null;
  estimates: FollowupEstimate[];
}

const viewSelect = {
  id: true, productId: true, offerId: true, flowId: true, status: true, productType: true, cashOnDelivery: true,
  simulated: true, agentRunId: true, createdAt: true, messages: true, estimates: true,
} satisfies Prisma.FollowUpSequenceSelect;

type SequenceRow = Prisma.FollowUpSequenceGetPayload<{ select: typeof viewSelect }>;

function toView(row: SequenceRow): FollowUpSequenceView {
  const messages = storedMessagesSchema.safeParse(row.messages);
  const estimates = storedEstimatesSchema.safeParse(row.estimates);
  return {
    id: row.id,
    productId: row.productId,
    offerId: row.offerId,
    flowId: row.flowId,
    status: row.status,
    productType: row.productType,
    cashOnDelivery: row.cashOnDelivery,
    simulated: row.simulated,
    agentRunId: row.agentRunId,
    createdAt: row.createdAt,
    messages: messages.success ? messages.data : null,
    estimates: estimates.success ? estimates.data : [],
  };
}

/**
 * Guarda la secuencia en BORRADOR dentro de la transacción del flujo y audita `followup_sequence.create`
 * en la misma transacción. Valida los mensajes y las estimaciones con Zod. No envía nada.
 */
export async function insertFlowSequence(
  ctx: TenantContext,
  tx: Tx,
  draft: FlowSequenceDraft,
  agent: { runId: string; simulated: boolean; output: { messages: FollowupMessage[]; estimates: FollowupEstimate[] } },
): Promise<{ id: string }> {
  assertCan(ctx, "data:write");
  const messages = parseInput(storedMessagesSchema, agent.output.messages);
  const estimates = parseInput(storedEstimatesSchema, agent.output.estimates);
  const sequence = await tx.followUpSequence.create({
    data: {
      organizationId: ctx.organizationId,
      productId: draft.productId,
      offerId: draft.offerId,
      flowId: draft.flowId,
      status: "DRAFT",
      productType: draft.productType,
      cashOnDelivery: draft.cashOnDelivery,
      messages,
      estimates,
      agentRunId: agent.runId,
      simulated: agent.simulated,
      createdById: ctx.userId,
    },
    select: { id: true },
  });
  await audit(ctx, {
    action: "followup_sequence.create",
    entityType: "FollowUpSequence",
    entityId: sequence.id,
    riskLevel: 1,
    metadata: {
      productId: draft.productId,
      flowId: draft.flowId,
      agentRunId: agent.runId,
      simulated: agent.simulated,
      cashOnDelivery: draft.cashOnDelivery,
      channels: [...new Set(messages.map((m) => m.channel))],
    },
  }, tx);
  return sequence;
}

/** Idempotencia del paso «Seguimiento»: el id si la secuencia existe en la organización; si no, null. */
export async function findSequenceId(ctx: TenantContext, id: string): Promise<string | null> {
  assertCan(ctx, "data:read");
  const row = await db.followUpSequence.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } });
  return row?.id ?? null;
}

/** Secuencia por id. Otra organización obtiene «no encontrado». */
export async function getSequence(ctx: TenantContext, id: string): Promise<FollowUpSequenceView> {
  assertCan(ctx, "data:read");
  const row = await db.followUpSequence.findFirst({ where: { id, organizationId: ctx.organizationId }, select: viewSelect });
  if (!row) throw new NotFoundError("La secuencia");
  return toView(row);
}

/**
 * Pantalla de la secuencia: la más reciente del producto (o null). Comprueba antes que el producto sea de la
 * organización: si no, «no encontrado» (404 en la página). Incluye el canal preferido (S-7) para la ayuda.
 * Con `sequenceId` (enlace «Revisar la secuencia» de un flujo, D-2 de la fase 3) carga esa secuencia, que debe
 * ser de la organización y del producto: si no, «no encontrado».
 */
export async function getLatestSequence(ctx: TenantContext, productId: string, opts: { sequenceId?: string | null } = {}) {
  assertCan(ctx, "data:read");
  const product = await db.product.findFirst({
    where: { id: productId, organizationId: ctx.organizationId },
    select: { id: true, name: true, status: true },
  });
  if (!product) throw new NotFoundError("El producto");
  let row: SequenceRow | null;
  if (opts.sequenceId) {
    const sequenceId = id.safeParse(opts.sequenceId);
    if (!sequenceId.success) throw new NotFoundError("La secuencia");
    row = await db.followUpSequence.findFirst({ where: { id: sequenceId.data, organizationId: ctx.organizationId, productId }, select: viewSelect });
    if (!row) throw new NotFoundError("La secuencia");
  } else {
    row = await db.followUpSequence.findFirst({
      where: { organizationId: ctx.organizationId, productId },
      orderBy: { createdAt: "desc" },
      select: viewSelect,
    });
  }
  const sequence = row ? toView(row) : null;
  return {
    product,
    sequence,
    preferredChannel: sequence ? followupChannels({ type: sequence.productType, cashOnDelivery: sequence.cashOnDelivery }).preferred : null,
  };
}

/** Para el enlace de la ficha del producto: la secuencia más reciente, si existe. */
export async function latestSequenceSummary(ctx: TenantContext, productId: string): Promise<{ id: string; createdAt: Date } | null> {
  assertCan(ctx, "data:read");
  return db.followUpSequence.findFirst({
    where: { organizationId: ctx.organizationId, productId },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
}

/** Resumen para la pantalla del flujo (id guardado en el paso «Seguimiento»). */
export async function flowSequenceSummary(ctx: TenantContext, id: string | undefined): Promise<{ id: string; messages: number; simulated: boolean } | null> {
  if (!id) return null;
  assertCan(ctx, "data:read");
  const row = await db.followUpSequence.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true, messages: true, simulated: true } });
  if (!row) return null;
  const messages = storedMessagesSchema.safeParse(row.messages);
  return { id: row.id, messages: messages.success ? messages.data.length : 0, simulated: row.simulated };
}
