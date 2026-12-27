import "server-only";
import { z } from "zod";
import type { Prisma, SalesPageFlow } from "@/generated/prisma/client";
import type { CampaignStatus, SalesPageFlowStatus, SalesPageKind, SalesPageStatus, SectionType } from "@/generated/prisma/enums";
import { label } from "@/lib/labels";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { dec } from "@/lib/money";
import { AppError, ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import { deterministicReviewWarnings, type ReviewSection } from "@/server/modules/agents/definitions/claims-review";
import { decideApproval, type ApprovalDecisionResult } from "@/server/modules/approvals/service";
import { FUNNEL_CAMPAIGN_KINDS, insertFunnelCampaign } from "@/server/modules/campaigns/service";
import { addOrderForms } from "@/server/modules/sales-pages/order-form";
import { sellingFacts } from "@/server/modules/products/selling-facts";
import { cashOnDeliveryFor, followupChannels } from "@/server/modules/followup-sequences/schema";
import { findSequenceId, flowSequenceSummary, insertFlowSequence } from "@/server/modules/followup-sequences/service";
import { insertComplementSteps, insertFunnelFromTemplate, mainStepIndex } from "@/server/modules/funnels/service";
import { activeJobForFlow, cancelJob, enqueueJob } from "@/server/modules/jobs/service";
import { createOfferInTx, draftOfferVersionWithAgent, findFlowOfferState, offerApprovalSnapshot, offerFacts, submitOfferForApproval } from "@/server/modules/offers/service";
import { attachComplementPage, findFlowComplements, flowComplementsSummary, hasActiveComplements, insertFlowComplements, submitComplementaryOffer } from "@/server/modules/offers/complementary";
import { slugify } from "@/server/modules/organizations/service";
import { readDesign } from "@/server/modules/sales-pages/design";
import { getSoleOwnerMode, getSoleOwnerStatus, SOLE_OWNER_RULE } from "@/server/modules/organizations/sole-owner";
import {
  applyReviewWarnings,
  attachProductImages,
  approvedOfferFacts,
  freeSlug,
  generateWithCopywriter,
  getSalesPage,
  insertSalesPage,
  isPageCopywritten,
  readSalesPageForReview,
  writeComplementCopy,
} from "@/server/modules/sales-pages/service";
import { COPY_SECTION_TYPES, hasPlaceholder, trustPendingNote } from "@/server/modules/sales-pages/content";
import { funnelTemplate, funnelTemplateKeySchema, MAX_FUNNEL_STEPS, pageTemplate } from "@/server/modules/sales-pages/templates";
import { assertCan, can, type TenantContext } from "@/server/permissions";
import { boolFromForm, id } from "@/server/validation";
import { shouldRelay, stepWorstCaseMs } from "./budget";
import { agentFailureMessage, EXTRAS_MESSAGES, TIMEOUT_MESSAGE } from "./messages";
import { AUTO_APPROVAL, getStep, initialSteps, nextPendingStep, readSteps, setStep, type FlowStep, type FlowStepKey, type FlowStepState } from "./steps";

/**
 * Flujo «Crear embudo con IA»: oferta (estratega) → aprobación humana → embudo (recomendador) → diseño →
 * redacción → revisión de afirmaciones → campaña (asistente de campañas, con el anuncio gancho) →
 * seguimiento (secuencia posventa de 5 mensajes en borrador) → ofertas complementarias (order bump, upsell y
 * downsell con sus dos páginas cortas, en borrador y con precio propuesto). Es una máquina de estados
 * guardada en `SalesPageFlow`; cada tramo lo ejecuta el job `sales-page.flow` y se detiene en la
 * aprobación. El resultado es un embudo completo en borrador (sus páginas enlazadas por pasos) y una
 * campaña en borrador, sin presupuesto, con variantes de anuncio, publicación y email que llevan tráfico a
 * la primera página; `salesPageId` apunta a la página principal y el id de la campaña queda en el paso
 * «Campaña». Los flujos anteriores al paso «Embudo» siguen creando una sola página. Solo una persona
 * aprueba la oferta (vía `decideApproval`): en la pantalla del flujo o, si puede aprobar, por adelantado al
 * lanzarlo (el job aplica esa decisión suya, nunca una propia), salvo en modo dueño único, donde la aprueba
 * la regla del dueño (sole-owner:v1) dentro de `submitOfferForApproval`. El job no publica, no envía nada, no
 * activa campañas ni gasta dinero: el anuncio gancho y la secuencia son borradores para copiar.
 */

export const SALES_PAGE_FLOW_JOB = "sales-page.flow";
const ACTIVE_STATUSES: SalesPageFlowStatus[] = ["QUEUED", "RUNNING", "WAITING_APPROVAL"];
/** El tipo de embudo es opcional: sin él, lo recomienda el agente tras la aprobación de la oferta. */
/** `reviewOffer`: quien puede aprobar prefiere revisar la oferta antes de que el flujo siga. */
const flowStartSchema = z.object({ productId: id, funnelTemplate: funnelTemplateKeySchema.optional(), reviewOffer: boolFromForm.optional() });
const flowListSchema = z.object({ productId: id });

export type { FlowStep, FlowStepKey, FlowStepState };

export interface SalesPageFlowView {
  id: string;
  productId: string;
  productName: string;
  offerId: string | null;
  offerName: string | null;
  salesPageId: string | null;
  /** Embudo creado por el flujo (el de su página principal), si existe. */
  funnelId: string | null;
  funnelName: string | null;
  /** Plantilla de embudo elegida (por una persona al lanzar el flujo o por el recomendador). */
  funnelTemplate: string | null;
  /** Nombre legible del tipo de embudo («Captación → Venta → Gracias»). */
  funnelTemplateName: string | null;
  /** Quién eligió el tipo: una persona al lanzar el flujo o el recomendador. */
  funnelTemplateSource: "user" | "agent" | null;
  /** Páginas creadas por el flujo, en el orden del embudo. */
  pages: FlowPageView[];
  /** Campaña en borrador creada en el último paso, si existe. */
  campaign: { id: string; name: string; status: CampaignStatus; variants: number } | null;
  /** Secuencia de seguimiento en borrador creada en el paso «Seguimiento», si existe. */
  sequence: { id: string; messages: number; simulated: boolean } | null;
  /** Ofertas complementarias creadas en el paso «Ofertas complementarias», si existen. */
  complements: { offerId: string; count: number; approved: number; pending: number } | null;
  status: SalesPageFlowStatus;
  steps: FlowStep[];
  simulated: boolean;
  error: string | null;
  /** En cola o en curso sin tarea pendiente ni en curso: se ofrece «Reanudar». */
  interrupted: boolean;
  /** La tarea del flujo sigue en cola (sin recoger por el proceso de trabajo). */
  jobPending: boolean;
  /** En cola por un relevo: la tarea anterior pasó el siguiente paso a otra para no superar su tiempo máximo. */
  relayed: boolean;
  pendingVersion: { versionId: string; versionNumber: number; valueProposition: string; customerSegment: string; price: string; currency: string; simulated: boolean } | null;
  pendingApprovalId: string | null;
  lastRejectionNote: string | null;
  offerApproved: boolean;
  canApprove: boolean;
  canResume: boolean;
  canCancel: boolean;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
}

export interface FlowPageView {
  id: string;
  title: string;
  kind: SalesPageKind;
  /** Posición en el embudo (0 = primer paso); `null` en la página única de los flujos anteriores. */
  funnelStep: number | null;
  status: SalesPageStatus;
  simulated: boolean;
}

export interface FlowJobResult {
  flowId: string;
  /** Para enlazar la pantalla del flujo desde /tareas sin otra consulta. */
  productId: string;
  status: SalesPageFlowStatus;
  steps: { key: FlowStepKey; status: FlowStepState; simulated: boolean }[];
  notes: string[];
}

type FlowWithProduct = SalesPageFlow & { product: { name: string }; salesPage: { funnel: { id: string; name: string } | null } | null };

const flowInclude = {
  product: { select: { name: true } },
  salesPage: { select: { funnel: { select: { id: true, name: true } } } },
} satisfies Prisma.SalesPageFlowInclude;

async function loadFlow(ctx: TenantContext, flowId: string, client: Tx = db): Promise<FlowWithProduct> {
  const flow = await client.salesPageFlow.findFirst({ where: { id: flowId, organizationId: ctx.organizationId }, include: flowInclude });
  if (!flow) throw new NotFoundError("El flujo");
  return flow;
}

function stepsJson(steps: FlowStep[]): Prisma.InputJsonValue {
  return steps as unknown as Prisma.InputJsonValue;
}

async function enqueueFlowJob(ctx: TenantContext, flowId: string, key: string) {
  const { job } = await enqueueJob(ctx, SALES_PAGE_FLOW_JOB, { flowId }, { idempotencyKey: `sales-page-flow:${flowId}:${key}` });
  return job;
}

// --- Consulta ---

/** Páginas del flujo para la vista: las del embudo de su página principal o la página única. */
async function flowPages(ctx: TenantContext, flow: FlowWithProduct): Promise<FlowPageView[]> {
  if (!flow.salesPageId) return [];
  const select = { id: true, title: true, kind: true, funnelStep: true, status: true, simulated: true } as const;
  const funnelId = flow.salesPage?.funnel?.id;
  if (!funnelId) {
    const page = await db.salesPage.findFirst({ where: { id: flow.salesPageId, organizationId: ctx.organizationId }, select });
    return page ? [page] : [];
  }
  return db.salesPage.findMany({
    where: { funnelId, organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }],
    select,
  });
}

/** Campaña creada por el paso «Campaña» (su id se guarda en el valor del paso). */
async function flowCampaign(ctx: TenantContext, campaignId: string | undefined): Promise<SalesPageFlowView["campaign"]> {
  if (!campaignId) return null;
  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, organizationId: ctx.organizationId },
    select: { id: true, name: true, status: true, _count: { select: { variants: true } } },
  });
  return campaign ? { id: campaign.id, name: campaign.name, status: campaign.status, variants: campaign._count.variants } : null;
}

async function toView(ctx: TenantContext, flow: FlowWithProduct): Promise<SalesPageFlowView> {
  const steps = readSteps(flow.steps);
  const [job, snapshot, pages, campaign, sequence, complements] = await Promise.all([
    flow.status === "QUEUED" || flow.status === "RUNNING" ? activeJobForFlow(ctx, SALES_PAGE_FLOW_JOB, flow.id) : Promise.resolve(null),
    flow.offerId ? offerApprovalSnapshot(ctx, flow.offerId) : Promise.resolve(null),
    flowPages(ctx, flow),
    flowCampaign(ctx, getStep(steps, "campaign").value),
    flowSequenceSummary(ctx, getStep(steps, "sequence").value),
    flowComplementsSummary(ctx, flow.id),
  ]);
  const funnelStep = getStep(steps, "funnel");
  const interrupted = (flow.status === "QUEUED" || flow.status === "RUNNING") && !job;
  const latest = snapshot?.latest ?? null;
  const offerApproved = Boolean(snapshot?.offer.currentVersionId);
  const pendingVersion = latest && latest.id !== snapshot?.offer.currentVersionId
    ? { versionId: latest.id, versionNumber: latest.versionNumber, valueProposition: latest.valueProposition, customerSegment: latest.customerSegment, price: latest.price.toString(), currency: latest.currency, simulated: latest.simulated }
    : null;
  const canWrite = can(ctx, "data:write");
  const canRun = canWrite && can(ctx, "ai:run");
  return {
    id: flow.id,
    productId: flow.productId,
    productName: flow.product.name,
    offerId: flow.offerId,
    offerName: snapshot?.offer.name ?? null,
    salesPageId: flow.salesPageId,
    funnelId: flow.salesPage?.funnel?.id ?? null,
    funnelName: flow.salesPage?.funnel?.name ?? null,
    funnelTemplate: funnelStep.value ?? null,
    funnelTemplateName: funnelTemplate(funnelStep.value)?.name ?? null,
    funnelTemplateSource: funnelStep.value ? (funnelStep.requestedBy === "user" ? "user" : "agent") : null,
    pages,
    campaign,
    sequence,
    complements,
    status: flow.status,
    steps,
    simulated: flow.simulated,
    error: flow.error,
    interrupted,
    jobPending: job?.status === "PENDING",
    relayed: flow.status === "QUEUED" && nextPendingStep(steps)?.message === RELAY_NOTE,
    pendingVersion,
    pendingApprovalId: snapshot?.pendingApprovalId ?? null,
    lastRejectionNote: snapshot?.lastRejectionNote ?? null,
    offerApproved,
    canApprove: flow.status === "WAITING_APPROVAL" && Boolean(snapshot?.pendingApprovalId) && can(ctx, "approvals:decide") && ctx.actorType === "USER",
    canResume: canRun && (flow.status === "FAILED" || interrupted || (flow.status === "WAITING_APPROVAL" && offerApproved)),
    canCancel: canWrite && (ACTIVE_STATUSES.includes(flow.status) || flow.status === "FAILED"),
    createdAt: flow.createdAt,
    updatedAt: flow.updatedAt,
    finishedAt: flow.finishedAt,
  };
}

export async function getSalesPageFlow(ctx: TenantContext, flowId: string): Promise<SalesPageFlowView> {
  assertCan(ctx, "data:read");
  return toView(ctx, await loadFlow(ctx, flowId));
}

export async function listSalesPageFlows(ctx: TenantContext, raw: unknown): Promise<SalesPageFlowView[]> {
  assertCan(ctx, "data:read");
  const { productId } = parseInput(flowListSchema, raw);
  const flows = await db.salesPageFlow.findMany({
    where: { organizationId: ctx.organizationId, productId },
    include: flowInclude,
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return Promise.all(flows.map((flow) => toView(ctx, flow)));
}

/** Flujo no terminal (en cola, en curso o esperando aprobación) de un producto, si existe. */
export async function findActiveSalesPageFlow(ctx: TenantContext, productId: string) {
  assertCan(ctx, "data:read");
  return db.salesPageFlow.findFirst({
    where: { organizationId: ctx.organizationId, productId, status: { in: ACTIVE_STATUSES } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true },
  });
}

// --- Acciones de personas ---

/**
 * Lanza el flujo de un producto. Si una persona eligió el tipo de embudo, queda guardado en el paso
 * «Embudo» y el recomendador lo respeta. Si quien lo lanza puede aprobar y no pide revisar la oferta,
 * la aprueba por adelantado y el flujo no se detiene. Con un flujo activo lo devuelve sin tocar sus pasos.
 */
/** Lanzamiento automático tras la importación automática de Descubrir (modo dueño único). */
export interface FlowAutoLaunch {
  trigger: "dropi.auto-import";
  rule: typeof SOLE_OWNER_RULE;
  candidateId: string;
}

export async function startSalesPageFlow(
  ctx: TenantContext,
  raw: unknown,
  /** `enqueue: false`: lo ejecuta el Centro de mando dentro de su propio paso. */
  opts: { autoLaunch?: FlowAutoLaunch; enqueue?: boolean } = {},
): Promise<{ flowId: string; existing: boolean; productId: string }> {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  const { productId, funnelTemplate: requested, reviewOffer } = parseInput(flowStartSchema, raw);
  const autoLaunch = opts.autoLaunch;
  if (autoLaunch) {
    // Solo la tarea de análisis (SYSTEM) en modo dueño único; nunca un agente ni una persona por esta vía.
    if (ctx.actorType !== "SYSTEM") throw new ForbiddenError("El lanzamiento automático solo lo hace la tarea de análisis.");
    if (!can(ctx, "approvals:decide") || !(await getSoleOwnerMode(ctx)).effective) throw new PolicyError("Modo dueño único no activo.");
  }
  const autoApproveOffer = autoLaunch ? !reviewOffer : !reviewOffer && ctx.actorType === "USER" && can(ctx, "approvals:decide");
  const plan = requested ? funnelTemplate(requested) : null;
  const product = await db.product.findFirst({ where: { id: productId, organizationId: ctx.organizationId }, select: { id: true, status: true } });
  if (!product) throw new NotFoundError("El producto");
  if (product.status === "ARCHIVED") throw new ValidationError("El producto está archivado: restáuralo para crear su página de venta.");
  const { flow, existing } = await db.$transaction(async (tx) => {
    // Un solo flujo activo por producto: el bloqueo serializa dos inicios simultáneos.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sales-page-flow:${ctx.organizationId}:${productId}`}))`;
    const active = await tx.salesPageFlow.findFirst({
      where: { organizationId: ctx.organizationId, productId, status: { in: ACTIVE_STATUSES } },
      orderBy: { createdAt: "desc" },
    });
    if (active) return { flow: active, existing: true };
    const created = await tx.salesPageFlow.create({
      data: {
        organizationId: ctx.organizationId,
        productId,
        steps: stepsJson(initialSteps({ funnelTemplate: plan?.key, funnelTemplateName: plan?.name, autoApproveOffer, autoApproveRule: autoLaunch ? autoLaunch.rule : undefined })),
        createdById: ctx.userId,
      },
    });
    const metadata = {
      productId,
      autoApproveOffer,
      ...(plan ? { funnelTemplate: plan.key, requestedBy: "user" } : {}),
      ...(autoLaunch ? { autoLaunch: true, rule: autoLaunch.rule, trigger: autoLaunch.trigger, candidateId: autoLaunch.candidateId, requestedBy: "system" } : {}),
    };
    await audit(ctx, { action: "sales_page_flow.start", entityType: "SalesPageFlow", entityId: created.id, riskLevel: 1, metadata }, tx);
    return { flow: created, existing: false };
  });
  if (!existing && opts.enqueue !== false) await enqueueFlowJob(ctx, flow.id, "start");
  return { flowId: flow.id, existing, productId };
}

/**
 * Aprueba la versión pendiente de la oferta del flujo y lo reanuda. La decisión la toma
 * `decideApproval` (exige `approvals:decide` y una persona); aquí no hay ningún atajo.
 */
export async function approveFlowOffer(ctx: TenantContext, flowId: string): Promise<void> {
  const flow = await loadFlow(ctx, flowId);
  assertCan(ctx, "approvals:decide");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede aprobar la oferta.");
  if (flow.status !== "WAITING_APPROVAL" || !flow.offerId) throw new PolicyError("El flujo no está esperando la aprobación de la oferta.");
  const snapshot = await offerApprovalSnapshot(ctx, flow.offerId);
  if (!snapshot?.pendingApprovalId) throw new PolicyError("No hay ninguna solicitud de aprobación pendiente para esta oferta. Revisa la oferta y vuelve a solicitarla.");
  const result = await decideApproval(ctx, snapshot.pendingApprovalId, { decision: "APPROVED" });
  await afterApprovalDecision(ctx, result);
}

/** ¿Se puede reanudar? Devuelve el motivo si no. */
async function resumeBlocker(ctx: TenantContext, flow: SalesPageFlow): Promise<string | null> {
  if (flow.status === "QUEUED" || flow.status === "RUNNING") {
    const job = await activeJobForFlow(ctx, SALES_PAGE_FLOW_JOB, flow.id);
    if (job) return "El flujo ya está en marcha.";
  } else if (flow.status !== "FAILED" && flow.status !== "WAITING_APPROVAL") {
    return "El flujo ya terminó.";
  }
  const next = nextPendingStep(readSteps(flow.steps));
  const needsApprovedOffer = flow.status === "WAITING_APPROVAL" || (next !== null && next.key !== "offer" && next.key !== "approval");
  if (needsApprovedOffer) {
    const offer = flow.offerId ? await db.offer.findFirst({ where: { id: flow.offerId, organizationId: ctx.organizationId }, select: { currentVersionId: true } }) : null;
    if (!offer?.currentVersionId) return "La oferta todavía no tiene una versión aprobada. Una persona propietaria o administradora debe aprobarla para continuar.";
  }
  return null;
}

/** Vuelve a poner el flujo en cola: el paso fallido o interrumpido vuelve a pendiente y la aprobación concedida se da por hecha. */
async function requeue(ctx: TenantContext, flow: SalesPageFlow, key: string): Promise<{ jobId: string }> {
  const offer = flow.offerId ? await db.offer.findFirst({ where: { id: flow.offerId, organizationId: ctx.organizationId }, select: { currentVersionId: true } }) : null;
  const finishedAt = new Date().toISOString();
  const steps = readSteps(flow.steps).map((step): FlowStep => {
    if (step.status === "FAILED" || step.status === "RUNNING") return { ...step, status: "PENDING", error: undefined };
    if (step.key === "approval" && step.status === "WAITING" && offer?.currentVersionId) {
      return { ...step, status: "SUCCEEDED", message: "Oferta aprobada por una persona.", finishedAt };
    }
    return step;
  });
  await db.$transaction(async (tx) => {
    const { count } = await tx.salesPageFlow.updateMany({
      where: { id: flow.id, organizationId: ctx.organizationId, status: flow.status, updatedAt: flow.updatedAt },
      data: { status: "QUEUED", steps: stepsJson(readSteps(steps)), error: null, finishedAt: null },
    });
    if (count === 0) throw new PolicyError("El flujo cambió mientras tanto. Recarga la página.");
    await audit(ctx, { action: "sales_page_flow.resume", entityType: "SalesPageFlow", entityId: flow.id, riskLevel: 1, metadata: { from: flow.status, key } }, tx);
  });
  const job = await enqueueFlowJob(ctx, flow.id, key);
  return { jobId: job.id };
}

export async function resumeSalesPageFlow(ctx: TenantContext, flowId: string): Promise<{ jobId: string }> {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  const flow = await loadFlow(ctx, flowId);
  const blocker = await resumeBlocker(ctx, flow);
  if (blocker) throw new PolicyError(blocker);
  // La hora de la última modificación distingue cada reanudación (la cola deduplica por clave).
  return requeue(ctx, flow, `resume:${flow.updatedAt.getTime()}`);
}

export async function cancelSalesPageFlow(ctx: TenantContext, flowId: string): Promise<void> {
  assertCan(ctx, "data:write");
  const flow = await loadFlow(ctx, flowId);
  const from: SalesPageFlowStatus[] = [...ACTIVE_STATUSES, "FAILED"];
  if (!from.includes(flow.status)) throw new PolicyError("El flujo ya terminó.");
  await db.$transaction(async (tx) => {
    const { count } = await tx.salesPageFlow.updateMany({
      where: { id: flowId, organizationId: ctx.organizationId, status: { in: from } },
      data: { status: "CANCELLED", finishedAt: new Date() },
    });
    if (count === 0) throw new PolicyError("El flujo cambió mientras tanto. Recarga la página.");
    await audit(ctx, { action: "sales_page_flow.cancel", entityType: "SalesPageFlow", entityId: flowId, riskLevel: 1, metadata: { from: flow.status } }, tx);
  });
  // La tarea en cola se cancela si se puede; si no (otra persona la creó), al ejecutarse verá el flujo cancelado y no hará nada.
  const job = await activeJobForFlow(ctx, SALES_PAGE_FLOW_JOB, flowId);
  if (job?.status === "PENDING") await cancelJob(ctx, job.id).catch((error: unknown) => {
    if (!(error instanceof AppError)) throw error;
  });
}

/** Reanuda los flujos que esperaban la aprobación de esta oferta. Devuelve cuántos se pusieron en cola. */
export async function resumeFlowsForOffer(ctx: TenantContext, offerId: string, approvalId?: string): Promise<number> {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  const flows = await db.salesPageFlow.findMany({ where: { organizationId: ctx.organizationId, offerId, status: "WAITING_APPROVAL" } });
  let resumed = 0;
  for (const flow of flows) {
    if (await resumeBlocker(ctx, flow)) continue;
    try {
      await requeue(ctx, flow, approvalId ? `approval:${approvalId}` : `resume:${flow.updatedAt.getTime()}`);
      resumed += 1;
    } catch (error) {
      // Otro proceso lo reanudó a la vez: no es un fallo.
      if (!(error instanceof PolicyError)) throw error;
    }
  }
  return resumed;
}

/**
 * Se llama DESPUÉS de confirmar una decisión de aprobación (nunca dentro de su transacción): si se
 * aprobó una versión de oferta, reanuda los flujos que la esperaban.
 */
export async function afterApprovalDecision(ctx: TenantContext, result: ApprovalDecisionResult): Promise<number> {
  if (result.entityType !== "OfferVersion" || result.action !== "offer.approve" || result.decision !== "APPROVED") return 0;
  const version = await db.offerVersion.findFirst({ where: { id: result.entityId, organizationId: ctx.organizationId }, select: { offerId: true } });
  if (!version) return 0;
  return resumeFlowsForOffer(ctx, version.offerId, result.approvalId);
}

// --- Ejecución (solo desde el job) ---

type StepOutcome = {
  status: Extract<FlowStepState, "SUCCEEDED" | "SKIPPED" | "WAITING" | "FAILED">;
  message?: string;
  error?: string;
  simulated?: boolean;
  agentRunId?: string;
  /** Resultado corto que se guarda en el paso (p. ej. la plantilla de embudo elegida). */
  value?: string;
  /** Pasos posteriores que quedan resueltos con este (p. ej. aprobación omitida con la oferta aprobada). */
  also?: { key: FlowStepKey; status: "SKIPPED" | "SUCCEEDED"; message: string }[];
};

interface StepRun {
  ctx: TenantContext;
  flow: SalesPageFlow;
  steps: FlowStep[];
  deps?: RunnerDeps;
}

const CANCELLED_NOTE = "El flujo se canceló o ya no estaba en curso: no se guardan más cambios.";
/** El flujo dejó de estar en curso (cancelado) mientras se ejecutaba el paso: se revierte lo que iba a guardar. */
const NOT_RUNNING = "El flujo ya no está en curso.";

const agentFailed = (result: { status: string; error: string | null; runId: string; simulated: boolean }): StepOutcome => ({
  status: "FAILED",
  error: agentFailureMessage(result.status, result.error),
  agentRunId: result.runId,
  simulated: result.simulated,
});

export async function productFacts(ctx: TenantContext, productId: string) {
  const product = await db.product.findFirstOrThrow({
    where: { id: productId, organizationId: ctx.organizationId },
    include: { features: { orderBy: { position: "asc" } } },
  });
  const facts = {
    name: product.name,
    type: product.type,
    ...sellingFacts(product),
    price: product.price.toString(),
    currency: product.currency,
  };
  return {
    product,
    facts,
    /** Con abastecimiento, plazos y lugar de envío (diseñador y recomendador de embudo). */
    designFacts: { ...facts, sourcing: product.sourcing, leadTimeMinDays: product.leadTimeMinDays, leadTimeMaxDays: product.leadTimeMaxDays, shipsFromCountry: product.shipsFromCountry, cashOnDelivery: cashOnDeliveryFor(product) },
  };
}

async function approvedOffer(ctx: TenantContext, flow: SalesPageFlow) {
  const offer = flow.offerId
    ? await db.offer.findFirst({ where: { id: flow.offerId, organizationId: ctx.organizationId }, include: { currentVersion: true } })
    : null;
  return offer?.currentVersion ? { ...offer, currentVersion: offer.currentVersion } : null;
}

/** Páginas creadas por el flujo: todas las del embudo (en orden) o la página única de los flujos anteriores. */
async function flowPageIds(ctx: TenantContext, flow: SalesPageFlow): Promise<string[]> {
  if (!flow.salesPageId) return [];
  const main = await db.salesPage.findFirst({ where: { id: flow.salesPageId, organizationId: ctx.organizationId }, select: { id: true, funnelId: true } });
  if (!main) return [];
  if (!main.funnelId) return [main.id];
  const pages = await db.salesPage.findMany({
    where: { funnelId: main.funnelId, organizationId: ctx.organizationId, status: { not: "ARCHIVED" } },
    orderBy: [{ funnelStep: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  return pages.map((p) => p.id);
}

async function assertStillRunning(ctx: TenantContext, flowId: string) {
  const current = await db.salesPageFlow.findFirst({ where: { id: flowId, organizationId: ctx.organizationId }, select: { status: true } });
  if (current?.status !== "RUNNING") throw new PolicyError(NOT_RUNNING);
}

/**
 * Muestra en el paso en curso por qué página va («Página 2 de 3: «Venta»…»). Solo escribe si el flujo
 * sigue en curso; si no (cancelado), aborta el paso sin pisar la cancelación.
 */
async function reportProgress(ctx: TenantContext, flowId: string, steps: FlowStep[], key: FlowStepKey, message: string) {
  const { count } = await db.salesPageFlow.updateMany({
    where: { id: flowId, organizationId: ctx.organizationId, status: "RUNNING" },
    data: { steps: stepsJson(setStep(steps, key, { message: message.slice(0, 500) })) },
  });
  if (count === 0) throw new PolicyError(NOT_RUNNING);
}

async function currentOfferPrice(ctx: TenantContext, versionId: string) {
  return (await db.offerVersion.findFirstOrThrow({ where: { id: versionId, organizationId: ctx.organizationId }, select: { price: true } })).price;
}

/** Paso 1: oferta. Reutiliza una oferta existente cuando puede; si no, crea una con los datos del producto y la propone el estratega. */
async function runOfferStep({ ctx, flow, deps }: StepRun): Promise<StepOutcome & { offerId?: string }> {
  const state = await findFlowOfferState(ctx, flow.productId);
  if (state?.offer.currentVersionId && state.latest && state.pendingApprovalId && !dec(state.latest.price).equals(dec(await currentOfferPrice(ctx, state.offer.currentVersionId)))) {
    // La persona cambió el precio al lanzar y falta aprobarlo: no se construye con el precio anterior.
    return { status: "SKIPPED", offerId: state.offer.id, message: `«${state.offer.name}» tiene un precio nuevo pendiente de aprobación.` };
  }
  if (state?.offer.currentVersionId) {
    const message = `Se usa la oferta aprobada «${state.offer.name}».`;
    return { status: "SKIPPED", message, offerId: state.offer.id, also: [{ key: "approval", status: "SKIPPED", message }] };
  }
  let offerId: string;
  if (state) {
    offerId = state.offer.id;
    if (state.pendingApprovalId) return { status: "SKIPPED", offerId, message: `Ya hay una versión de «${state.offer.name}» pendiente de aprobación.` };
    // El estratega copiaría la garantía con un contexto que no es una persona: se usa la versión registrada por la persona.
    if (state.latest?.guarantee) return { status: "SKIPPED", offerId, message: `Se usa la versión registrada por una persona en «${state.offer.name}».` };
    const { count } = await db.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { offerId } });
    if (count === 0) throw new PolicyError(NOT_RUNNING);
  } else {
    const { product, facts } = await productFacts(ctx, flow.productId);
    offerId = await db.$transaction(async (tx) => {
      const offer = await createOfferInTx(ctx, {
        name: product.name.slice(0, 200),
        productId: product.id,
        valueProposition: (facts.description || "Propuesta de valor por definir").slice(0, 3000),
        customerSegment: (product.targetAudience?.trim() || "Público por definir").slice(0, 1000),
        price: product.price.toString(),
        currency: product.currency,
        guarantee: null,
      }, tx);
      const { count } = await tx.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { offerId: offer.id } });
      if (count === 0) throw new PolicyError(NOT_RUNNING); // revierte la oferta recién creada
      return offer.id;
    });
  }
  const result = await draftOfferVersionWithAgent(ctx, offerId, deps);
  if (result.status !== "SUCCEEDED") return { ...agentFailed(result), offerId };
  return { status: "SUCCEEDED", offerId, message: "El estratega propuso una versión de la oferta.", agentRunId: result.runId, simulated: result.simulated };
}

/**
 * Paso 2: aprobación de la oferta. En modo dueño único, la regla del dueño la aprueba dentro de
 * `submitOfferForApproval` (misma transacción). Si quien lanzó el flujo la aprobó por adelantado y sigue
 * pudiendo aprobar, se aplica su decisión (a su nombre y auditada). Si no, solicita la aprobación y pausa
 * el flujo. El job nunca decide por su cuenta.
 */
async function runApprovalStep({ ctx, flow, steps }: StepRun): Promise<StepOutcome> {
  if (!flow.offerId) return { status: "FAILED", error: "El flujo no tiene oferta. Pulsa «Reanudar» para crearla." };
  const offer = await db.offer.findFirst({
    where: { id: flow.offerId, organizationId: ctx.organizationId },
    include: { versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { id: true } } },
  });
  if (!offer) return { status: "FAILED", error: "La oferta del flujo ya no existe." };
  if (offer.currentVersionId && offer.currentVersionId === offer.versions[0]?.id) {
    return { status: "SUCCEEDED", message: "La oferta ya tiene una versión aprobada." };
  }
  const approval = await submitOfferForApproval(ctx, flow.offerId);
  if (approval.status === "APPROVED" && approval.autoApproved) {
    // La regla del dueño ya la aprobó en la misma transacción: no hay decisión que simular.
    return { status: "SUCCEEDED", message: "Oferta aprobada automáticamente en modo dueño único." };
  }
  const approvalStep = getStep(steps, "approval");
  const preApproved = approvalStep.value === AUTO_APPROVAL && flow.createdById !== null && flow.createdById === ctx.userId;
  if (preApproved && approvalStep.autoApproveRule === SOLE_OWNER_RULE) {
    // Lanzado por la regla (Descubrir) y la regla no aprobó: decide una persona. Nunca se simula un USER.
    if (!(await getSoleOwnerStatus(ctx)).soleOwner) {
      // Si ya hay más de un miembro, la aprobación vuelve a ser de una persona (CA-51).
      return { status: "WAITING", message: "Esperando la aprobación de una persona: la organización ya no tiene un único miembro." };
    }
    return { status: "WAITING", message: "Esperando la aprobación de una persona: el modo dueño único o su interruptor de ofertas está desactivado en Administración." };
  }
  if (preApproved && can(ctx, "approvals:decide")) {
    // La decisión es de la persona que lanzó el flujo (con su rol actual), tomada al lanzarlo.
    const person: TenantContext = { ...ctx, actorType: "USER" };
    await decideApproval(person, approval.id, { decision: "APPROVED", note: "Aprobada por adelantado al lanzar el flujo con IA." });
    return { status: "SUCCEEDED", message: "Oferta aprobada por adelantado por quien lanzó el flujo." };
  }
  return { status: "WAITING", message: "Esperando la aprobación de una persona propietaria o administradora." };
}

/**
 * Paso 3: el recomendador elige la plantilla de embudo según el tipo de producto y la oferta aprobada.
 * Si una persona eligió el tipo al lanzar el flujo, el recomendador lo confirma y explica cada paso.
 */
async function runFunnelStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  const current = getStep(steps, "funnel");
  if (flow.salesPageId) return { status: "SKIPPED", message: "La página ya estaba creada.", value: current.value };
  const chosen = current.requestedBy === "user";
  if (chosen && !funnelTemplate(current.value)) return { status: "FAILED", error: "El tipo de embudo elegido ya no existe. Cancela el flujo y crea otro." };
  const offer = await approvedOffer(ctx, flow);
  if (!offer) return { status: "FAILED", error: "La oferta no tiene una versión aprobada." };
  const { product, designFacts } = await productFacts(ctx, flow.productId);
  const result = await runAgent(ctx, "funnel-planner", {
    product: { ...designFacts, targetAudience: product.targetAudience },
    offer: offerFacts(offer.name, offer.currentVersion),
    requestedTemplate: chosen ? current.value : null,
  }, { deps });
  if (result.status !== "SUCCEEDED" || !result.output) return agentFailed(result);
  const plan = funnelTemplate(result.output.funnelTemplate);
  if (!plan) return { status: "FAILED", error: "El recomendador eligió un embudo que no existe.", agentRunId: result.runId, simulated: result.simulated };
  const route = plan.steps.map((s) => s.title).join(" → ");
  // El aviso va antes de la justificación para que el recorte a 500 caracteres no lo elimine.
  const notRecommended = chosen && !plan.productTypes.includes(product.type)
    ? ` No es el tipo recomendado para un producto ${label("productTypeInSentence", product.type)}.`
    : "";
  const message = (chosen
    ? `Embudo «${plan.name}» (elegido por ti): ${route}.${notRecommended} ${result.output.rationale}`
    : `Embudo «${plan.name}»: ${route}. ${result.output.rationale}`).slice(0, 500);
  return { status: "SUCCEEDED", value: plan.key, message, agentRunId: result.runId, simulated: result.simulated };
}

type DesignOutput = { template: string; sections: { type: SectionType; enabled: boolean }[]; design: unknown; rationale: string };

const layoutOf = (out: DesignOutput) => ({
  order: out.sections.map((s) => s.type),
  enabled: Object.fromEntries(out.sections.map((s) => [s.type, s.enabled])) as Partial<Record<SectionType, boolean>>,
});

/**
 * Paso 4: el diseñador propone la disposición de cada página del embudo elegido, una ejecución por
 * página y en serie; el estilo común es el de la página principal. Si falla una página no se crea nada.
 * Después se crean en borrador todas las páginas, en la misma transacción que se enlaza al flujo. En los
 * flujos anteriores (sin embudo) se diseña y crea solo la página de venta.
 */
async function runDesignStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  if (flow.salesPageId) return { status: "SUCCEEDED", message: "La página ya estaba creada." };
  const offer = await approvedOffer(ctx, flow);
  if (!offer) return { status: "FAILED", error: "La oferta no tiene una versión aprobada." };
  const funnelKey = getStep(steps, "funnel").value;
  const plan = funnelKey ? funnelTemplate(funnelKey) : null;
  if (funnelKey && !plan) return { status: "FAILED", error: "La plantilla de embudo elegida ya no existe. Cancela el flujo y crea otro." };
  if (plan && plan.steps.length > MAX_FUNNEL_STEPS) return { status: "FAILED", error: "El embudo tiene demasiados pasos para diseñarlo de una vez." };
  const { product, designFacts } = await productFacts(ctx, flow.productId);
  const offerInput = offerFacts(offer.name, offer.currentVersion);
  const targets: { title: string | null; template: string | null; funnelStep: { kind: SalesPageKind; step: number; totalSteps: number; nextKind: SalesPageKind | null } | null }[] = plan
    ? plan.steps.map((step, index) => {
      const nextStep = plan.steps[index + 1];
      return {
        title: step.title,
        template: step.template,
        funnelStep: { kind: pageTemplate(step.template).kind, step: index + 1, totalSteps: plan.steps.length, nextKind: nextStep ? pageTemplate(nextStep.template).kind : null },
      };
    })
    : [{ title: null, template: null, funnelStep: null }];
  const outputs: DesignOutput[] = [];
  let simulated = false;
  let runId = "";
  for (const [index, target] of targets.entries()) {
    if (target.title) await reportProgress(ctx, flow.id, steps, "design", `Página ${index + 1} de ${targets.length}: «${target.title}»…`);
    const result = await runAgent(ctx, "page-designer", {
      product: designFacts,
      offer: offerInput,
      allowedTemplates: target.template ? [target.template] : null,
      funnelStep: target.funnelStep,
    }, { deps });
    simulated ||= result.simulated;
    if (result.status !== "SUCCEEDED" || !result.output) {
      const failed = agentFailed(result);
      return { ...failed, error: (target.title ? `${target.title}: ${failed.error}` : failed.error)?.slice(0, 500), simulated };
    }
    outputs.push(result.output);
    runId = result.runId;
  }
  const out = outputs[plan ? mainStepIndex(plan.key) : 0]!;
  const finishedAt = new Date().toISOString();
  const imageCount = await db.productAsset.count({ where: { productId: product.id, kind: "IMAGE" } });
  const imagesNote = imageCount
    ? " Imágenes del producto colocadas en la portada; puedes cambiarlas en el editor."
    : " El producto no tiene imágenes: súbelas en su ficha y elígelas en el editor de cada sección.";
  // Si la justificación ya nombra la plantilla, no se repite.
  const design = plan
    ? `${plan.steps.length} páginas creadas en borrador: ${plan.steps.map((s, i) => `${s.title} («${outputs[i]!.template}»)`).join(", ")}.`
    : (out.rationale.includes(`«${out.template}»`) ? out.rationale : `Plantilla «${out.template}». ${out.rationale}`);
  const message = `${design}${imagesNote}`.slice(0, 500);
  const layout = { ...layoutOf(out), design: out.design };
  await db.$transaction(async (tx) => {
    // Si se canceló mientras el diseñador trabajaba, no se crea nada.
    const current = await tx.salesPageFlow.findFirst({ where: { id: flow.id, organizationId: ctx.organizationId }, select: { status: true } });
    if (current?.status !== "RUNNING") throw new PolicyError(NOT_RUNNING);
    const base = slugify(product.name) || "pagina";
    const created = plan
      ? await insertFunnelFromTemplate(
        ctx,
        { template: plan.key, name: product.name, description: `Creado con IA: ${plan.name}.`, productId: product.id, offerId: offer.id, slugBase: base.slice(0, 50) },
        tx,
        { design: out.design, pages: outputs.map(layoutOf) },
      )
      : null;
    const page = created
      ? { id: created.mainPageId }
      : await insertSalesPage(ctx, { title: `${product.name} — venta`.slice(0, 200), slug: await freeSlug(ctx, `${base}-venta`, tx), productId: product.id, offerId: offer.id, template: out.template }, tx, layout);
    // Las imágenes del producto se colocan sin IA: el diseñador no elige ni inventa imágenes.
    const pageIds = created
      ? (await tx.salesPage.findMany({ where: { funnelId: created.funnel.id, organizationId: ctx.organizationId }, select: { id: true } })).map((p) => p.id)
      : [page.id];
    await attachProductImages(ctx, product.id, pageIds, tx);
    if (cashOnDeliveryFor(product)) await addOrderForms(ctx, pageIds, tx);
    const next = setStep(steps, "design", { status: "SUCCEEDED", message, agentRunId: runId, simulated, finishedAt, error: undefined });
    // Condicional: si otro proceso ya enlazó una página, o el flujo se canceló entretanto, se revierte lo
    // creado (nunca dos páginas o embudos por flujo, ninguno en un flujo cancelado).
    const { count } = await tx.salesPageFlow.updateMany({
      where: { id: flow.id, organizationId: ctx.organizationId, salesPageId: null, status: "RUNNING" },
      data: { salesPageId: page.id, steps: stepsJson(next) },
    });
    if (count === 0) throw new PolicyError("El flujo ya tenía una página o ya no está en curso.");
  });
  return { status: "SUCCEEDED", message, agentRunId: runId, simulated };
}

function estimatesNote(count: number): string {
  return count ? ` ${count} ${count === 1 ? "valor estimado" : "valores estimados"} por la IA para confirmar.` : "";
}

/**
 * Secciones activas con texto que conservan texto de guía entre corchetes (la publicación las bloquea) y
 * nota de la prueba social y la urgencia pendientes de una persona.
 */
async function pendingTextNotes(ctx: TenantContext, pageIds: string[]): Promise<{ placeholders: number; trust: string }> {
  let placeholders = 0;
  const sections = [];
  for (const pageId of pageIds) {
    const page = await getSalesPage(ctx, pageId);
    placeholders += page.sections.filter((s) => s.enabled && COPY_SECTION_TYPES.includes(s.type)
      && [s.content.title, s.content.body, s.content.ctaLabel, ...s.content.items].some((text) => hasPlaceholder(text))).length;
    sections.push(...page.sections);
  }
  return { placeholders, trust: trustPendingNote(sections) };
}

function placeholderNote(count: number): string {
  if (!count) return "";
  return count === 1
    ? " 1 sección conserva texto de guía entre corchetes: revísala en el editor."
    : ` ${count} secciones conservan texto de guía entre corchetes: revísalas en el editor.`;
}

/**
 * Paso 5: el copywriter redacta las secciones activas de cada página en borrador con la versión aprobada
 * de la oferta. En un embudo, al reanudar no se repiten las páginas ya redactadas.
 */
async function runCopyStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  const pageIds = await flowPageIds(ctx, flow);
  if (!pageIds.length) return { status: "FAILED", error: "La página del flujo ya no existe." };
  const many = pageIds.length > 1;
  let written = 0;
  let estimates = 0;
  let last: { runId: string; simulated: boolean } | null = null;
  let simulated = false;
  for (const [index, pageId] of pageIds.entries()) {
    const page = await getSalesPage(ctx, pageId);
    if (page.status !== "DRAFT" || (many && isPageCopywritten(page))) continue;
    if (many) await reportProgress(ctx, flow.id, steps, "copy", `Página ${index + 1} de ${pageIds.length}: «${page.title}»…`);
    else await assertStillRunning(ctx, flow.id);
    const result = await generateWithCopywriter(ctx, pageId, { deps });
    if (result.status !== "SUCCEEDED") {
      const failed = agentFailed(result);
      return { ...failed, error: (many ? `«${page.title}»: ${failed.error}` : failed.error)?.slice(0, 500) };
    }
    written += 1;
    estimates += result.output?.estimates.length ?? 0;
    simulated ||= result.simulated;
    last = result;
  }
  if (!last) return { status: "SUCCEEDED", message: "Las páginas ya estaban redactadas." };
  const notes = await pendingTextNotes(ctx, pageIds);
  const message = (many ? `Texto redactado en ${written} ${written === 1 ? "página" : "páginas"} del embudo.` : "Texto redactado en las secciones activas.")
    + estimatesNote(estimates) + placeholderNote(notes.placeholders) + notes.trust;
  return { status: "SUCCEEDED", message: message.slice(0, 500), agentRunId: last.runId, simulated };
}

/**
 * Une los avisos del modelo con los deterministas, por sección: sin duplicados, máximo 10 por sección
 * y 300 caracteres por aviso. Un aviso del modelo va a la primera sección de su tipo.
 */
export function mergeWarnings(
  sections: (ReviewSection & { id: string })[],
  model: { sectionType: string; excerpt: string; reason: string }[],
  deterministic: Map<string, { excerpt: string; reason: string }[]>,
): Map<string, string[]> {
  const bySection = new Map<string, string[]>();
  const add = (sectionId: string, w: { excerpt: string; reason: string }) => {
    const text = `«${w.excerpt.trim()}»: ${w.reason.trim()}`.slice(0, 300);
    const list = bySection.get(sectionId) ?? [];
    if (!list.includes(text) && list.length < 10) list.push(text);
    bySection.set(sectionId, list);
  };
  for (const section of sections) for (const w of deterministic.get(section.id) ?? []) add(section.id, w);
  for (const w of model) {
    const section = sections.find((s) => s.type === w.sectionType);
    if (section) add(section.id, w);
  }
  return bySection;
}

/**
 * Paso 6: el revisor señala afirmaciones sin respaldo en cada página en borrador; los avisos se guardan
 * en cada sección (todas las páginas en una sola transacción, condicionada a que el flujo siga en curso).
 */
async function runReviewStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  const pageIds = await flowPageIds(ctx, flow);
  if (!pageIds.length) return { status: "FAILED", error: "La página del flujo ya no existe." };
  const { facts } = await productFacts(ctx, flow.productId);
  const reviews: { pageId: string; merged: Map<string, string[]> }[] = [];
  let last: { runId: string; simulated: boolean } | null = null;
  let simulated = false;
  const many = pageIds.length > 1;
  for (const [index, pageId] of pageIds.entries()) {
    const { page, sections } = await readSalesPageForReview(ctx, pageId);
    if (page.status !== "DRAFT" || !sections.length) continue;
    if (many) await reportProgress(ctx, flow.id, steps, "review", `Página ${index + 1} de ${pageIds.length}: «${page.title}»…`);
    else await assertStillRunning(ctx, flow.id);
    const offer = approvedOfferFacts(page.offer);
    if (!offer) return { status: "FAILED", error: `La oferta de «${page.title}» no tiene una versión aprobada.`.slice(0, 500) };
    const input = sections.map(({ type, title, body, items, ctaLabel }) => ({ type, title, body, items, ctaLabel }));
    const result = await runAgent(ctx, "claims-reviewer", { product: facts, offer, sections: input }, { deps });
    if (result.status !== "SUCCEEDED" || !result.output) return agentFailed(result);
    // Los avisos deterministas se calculan siempre, también con un proveedor real.
    const deterministic = new Map(sections.map((s) => [s.id, deterministicReviewWarnings([s], offer)]));
    reviews.push({ pageId, merged: mergeWarnings(sections, result.output.warnings, deterministic) });
    simulated ||= result.simulated;
    last = result;
  }
  if (!last) return { status: "SKIPPED", message: "No hay secciones con texto que revisar." };
  const lists = reviews.flatMap((r) => [...r.merged.values()]);
  const total = lists.reduce((n, list) => n + list.length, 0);
  const affected = lists.filter((list) => list.length).length;
  const message = total
    ? `${total} ${total === 1 ? "aviso" : "avisos"} para revisar en ${affected} ${affected === 1 ? "sección" : "secciones"}.`
    : "No se encontraron afirmaciones sin respaldo.";
  const finishedAt = new Date().toISOString();
  const runId = last.runId;
  await db.$transaction(async (tx) => {
    for (const review of reviews) await applyReviewWarnings(ctx, review.pageId, review.merged, tx);
    const next = setStep(steps, "review", { status: "SUCCEEDED", message, agentRunId: runId, simulated, finishedAt, error: undefined });
    const { count } = await tx.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { steps: stepsJson(next) } });
    if (count === 0) throw new PolicyError(NOT_RUNNING); // revierte los avisos
  });
  return { status: "SUCCEEDED", message, agentRunId: runId, simulated };
}

const campaignMessage = (name: string, created: number) =>
  `Campaña en borrador «${name}» con ${created} ${created === 1 ? "variante" : "variantes"}. Revisa los textos y define el presupuesto antes de activarla.`.slice(0, 500);

/**
 * Paso 7: campaña. El asistente de campañas prepara anuncios, publicaciones y un email para llevar
 * tráfico a la primera página del embudo, y en la misma llamada el anuncio gancho (3 hooks, formato y
 * prompts). Se guarda una campaña en BORRADOR, sin presupuesto ni fechas, en la misma transacción que se
 * marca el paso; si el flujo se canceló entretanto, no se guarda nada.
 */
async function runCampaignStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  const current = getStep(steps, "campaign");
  if (current.value && (await db.campaign.findFirst({ where: { id: current.value, organizationId: ctx.organizationId }, select: { id: true } }))) {
    return { status: "SUCCEEDED", message: current.message ?? "La campaña ya estaba creada.", value: current.value };
  }
  const offer = await approvedOffer(ctx, flow);
  if (!offer) return { status: "FAILED", error: "La oferta no tiene una versión aprobada." };
  const pageIds = await flowPageIds(ctx, flow);
  const entry = pageIds[0]
    ? await db.salesPage.findFirst({ where: { id: pageIds[0], organizationId: ctx.organizationId }, select: { id: true, kind: true, title: true, design: true } })
    : null;
  const { product } = await productFacts(ctx, flow.productId);
  const capture = entry?.kind === "OPTIN";
  const objective = capture
    ? `Captar contactos interesados en «${offer.name}» con la página «${entry.title}» y llevarlos a la compra con el resto del embudo.`
    : `Vender «${offer.name}» llevando tráfico a la página «${entry?.title ?? product.name}».`;
  const audience = offer.currentVersion.customerSegment || product.targetAudience || "Por definir: describe a quién va dirigida.";
  const name = `${product.name} · ${capture ? "captación" : "venta"}`;
  const channel = "META" as const;

  await assertStillRunning(ctx, flow.id);
  const result = await runAgent(ctx, "campaign-assistant", {
    campaign: { name, objective, audience, channel },
    offer: offerFacts(offer.name, offer.currentVersion),
    kinds: [...FUNNEL_CAMPAIGN_KINDS],
    variantsPerKind: 2,
    adKit: true,
    product: { name: product.name, type: product.type },
    accent: entry ? readDesign(entry.design).accent : null,
  }, { deps });
  if (result.status !== "SUCCEEDED" || !result.output) return agentFailed(result);
  const output = result.output;

  const finishedAt = new Date().toISOString();
  const { campaign, created } = await db.$transaction(async (tx) => {
    const draft = await insertFunnelCampaign(ctx, tx, {
      name, objective, audience, channel, currency: offer.currentVersion.currency, productId: flow.productId, offerId: offer.id, salesPageId: entry?.id ?? flow.salesPageId,
    }, { runId: result.runId, simulated: result.simulated, output });
    const next = setStep(steps, "campaign", {
      status: "SUCCEEDED", message: campaignMessage(draft.campaign.name, draft.created), value: draft.campaign.id, agentRunId: result.runId, simulated: result.simulated, finishedAt, error: undefined,
    });
    const { count } = await tx.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { steps: stepsJson(next) } });
    if (count === 0) throw new PolicyError(NOT_RUNNING); // revierte la campaña
    return draft;
  });
  return { status: "SUCCEEDED", message: campaignMessage(campaign.name, created), value: campaign.id, agentRunId: result.runId, simulated: result.simulated };
}

const sequenceMessage = (preferred: "EMAIL" | "WHATSAPP") =>
  `Secuencia en borrador de 5 mensajes (canal preferido: ${label("followupChannel", preferred)}). No se envía: cópiala desde la ficha del producto.`;

/**
 * Paso 8: seguimiento. El redactor de secuencias prepara 5 mensajes posventa (entrega, activación o uso,
 * reseña real, recompra y referidos) según el tipo de producto y el pago contra entrega. Se guardan en
 * BORRADOR en la misma transacción que se marca el paso; si el flujo se canceló entretanto, no se guarda
 * nada. No se envía ningún mensaje.
 */
async function runSequenceStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  const current = getStep(steps, "sequence");
  if (current.value && (await findSequenceId(ctx, current.value))) {
    return { status: "SUCCEEDED", message: current.message ?? "La secuencia ya estaba creada.", value: current.value };
  }
  const offer = await approvedOffer(ctx, flow);
  if (!offer) return { status: "FAILED", error: "La oferta no tiene una versión aprobada." };
  const { product, designFacts } = await productFacts(ctx, flow.productId);
  const cashOnDelivery = cashOnDeliveryFor(product);
  const { allowed, preferred } = followupChannels({ type: product.type, cashOnDelivery });
  const pageIds = await flowPageIds(ctx, flow);
  const thankYou = pageIds.length
    ? await db.salesPage.findFirst({ where: { id: { in: pageIds }, organizationId: ctx.organizationId, kind: "THANK_YOU" }, select: { title: true } })
    : null;

  await assertStillRunning(ctx, flow.id);
  const result = await runAgent(ctx, "followup-sequence", {
    product: designFacts,
    offer: offerFacts(offer.name, offer.currentVersion),
    cashOnDelivery,
    allowedChannels: allowed,
    preferredChannel: preferred,
    thankYouPageTitle: thankYou?.title ?? null,
  }, { deps });
  if (result.status !== "SUCCEEDED" || !result.output) return agentFailed(result);
  const output = result.output;

  const finishedAt = new Date().toISOString();
  const message = sequenceMessage(preferred);
  const sequence = await db.$transaction(async (tx) => {
    const created = await insertFlowSequence(ctx, tx, {
      productId: flow.productId, offerId: offer.id, flowId: flow.id, productType: product.type, cashOnDelivery,
    }, { runId: result.runId, simulated: result.simulated, output });
    const next = setStep(steps, "sequence", {
      status: "SUCCEEDED", message, value: created.id, agentRunId: result.runId, simulated: result.simulated, finishedAt, error: undefined,
    });
    const { count } = await tx.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { steps: stepsJson(next) } });
    if (count === 0) throw new PolicyError(NOT_RUNNING); // revierte la secuencia
    return created;
  });
  return { status: "SUCCEEDED", message, value: sequence.id, agentRunId: result.runId, simulated: result.simulated };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Paso 9: ofertas complementarias. Una sola ejecución del estratega de ofertas complementarias propone el order
 * bump, el upsell y el downsell (con precio PROPUESTO) y el texto de las dos páginas cortas. En una transacción se
 * guardan las 3 ofertas en borrador, se crean las páginas de upsell y downsell tras la de venta (venta → upsell →
 * downsell → resto) y se marca el paso; si el flujo se canceló entretanto, no se guarda nada. Después, una
 * transacción por oferta pide su aprobación: en modo dueño único con el interruptor de ofertas, la regla
 * sole-owner:v1 la aprueba; si no, queda pendiente de una persona. El agente no aprueba ni pone enlaces de pago.
 */
async function runExtrasStep({ ctx, flow, steps, deps }: StepRun): Promise<StepOutcome> {
  if ((await findFlowComplements(ctx, flow.id)).length) return { status: "SUCCEEDED", message: EXTRAS_MESSAGES.alreadyCreated, value: flow.offerId ?? undefined };
  const { product, designFacts } = await productFacts(ctx, flow.productId);
  if (product.type === "SERVICE") return { status: "SKIPPED", message: EXTRAS_MESSAGES.service };
  const main = flow.salesPageId
    ? await db.salesPage.findFirst({ where: { id: flow.salesPageId, organizationId: ctx.organizationId }, select: { funnelId: true } })
    : null;
  const sales = main?.funnelId
    ? await db.salesPage.findFirst({ where: { funnelId: main.funnelId, organizationId: ctx.organizationId, kind: "SALES", status: { not: "ARCHIVED" } }, select: { id: true, design: true } })
    : null;
  if (!main?.funnelId || !sales) return { status: "SKIPPED", message: EXTRAS_MESSAGES.noSalesPage };
  const funnelId = main.funnelId;
  const offer = await approvedOffer(ctx, flow);
  if (!offer) return { status: "FAILED", error: "La oferta no tiene una versión aprobada." };
  if (await hasActiveComplements(ctx, offer.id)) return { status: "SKIPPED", message: EXTRAS_MESSAGES.alreadyHasComplements };

  await reportProgress(ctx, flow.id, steps, "extras", EXTRAS_MESSAGES.running);
  const version = offer.currentVersion;
  const result = await runAgent(ctx, "offer-complements", {
    product: { ...designFacts, type: product.type },
    offer: { ...offerFacts(offer.name, version), name: offer.name, purchaseConditions: version.purchaseConditions },
    accent: readDesign(sales.design).accent,
  }, { deps });
  if (result.status !== "SUCCEEDED" || !result.output) return agentFailed(result);
  const output = result.output;

  const finishedAt = new Date().toISOString();
  const created = await db.$transaction(async (tx) => {
    const rows = await insertFlowComplements(ctx, tx, {
      offerId: offer.id, productId: product.id, flowId: flow.id, currency: version.currency, runId: result.runId, simulated: result.simulated, output,
    });
    const pages = await insertComplementSteps(ctx, tx, { funnelId, productId: product.id, name: product.name, slugBase: (slugify(product.name) || "pagina").slice(0, 50) });
    for (const [kind, pageId, copy] of [["UPSELL", pages.upsellPageId, output.upsell.page], ["DOWNSELL", pages.downsellPageId, output.downsell.page]] as const) {
      await attachComplementPage(ctx, tx, rows[kind].id, pageId);
      await writeComplementCopy(ctx, pageId, { ...copy, runId: result.runId, simulated: result.simulated }, tx);
    }
    const next = setStep(steps, "extras", { status: "SUCCEEDED", message: EXTRAS_MESSAGES.created, value: offer.id, agentRunId: result.runId, simulated: result.simulated, finishedAt, error: undefined });
    const { count } = await tx.salesPageFlow.updateMany({ where: { id: flow.id, organizationId: ctx.organizationId, status: "RUNNING" }, data: { steps: stepsJson(next) } });
    if (count === 0) throw new PolicyError(NOT_RUNNING); // revierte ofertas, páginas y auditoría
    return rows;
  });

  // Una solicitud por oferta, cada una en su transacción: un fallo deja esa oferta en borrador y no detiene el resto.
  let approved = 0;
  let pending = 0;
  const failed: string[] = [];
  for (const kind of ["ORDER_BUMP", "UPSELL", "DOWNSELL"] as const) {
    try {
      const approval = await submitComplementaryOffer(ctx, created[kind].id);
      if (approval.status === "APPROVED") approved += 1;
      else pending += 1;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      failed.push(label("complementaryOfferKind", kind).toLowerCase());
    }
  }
  const counts = [approved ? plural(approved, "aprobada", "aprobadas") : "", pending ? plural(pending, "pendiente de aprobación", "pendientes de aprobación") : ""].filter(Boolean).join(" · ");
  const message = [
    EXTRAS_MESSAGES.created,
    counts ? `${counts}.` : "",
    ...failed.map((kind) => `El ${kind} quedó en borrador: pide su aprobación desde la ficha de la oferta.`),
  ].filter(Boolean).join(" ").slice(0, 500);
  return { status: "SUCCEEDED", message, value: offer.id, agentRunId: result.runId, simulated: result.simulated };
}

const STEP_RUNNERS: Record<FlowStepKey, (run: StepRun) => Promise<StepOutcome & { offerId?: string }>> = {
  offer: runOfferStep,
  approval: runApprovalStep,
  funnel: runFunnelStep,
  design: runDesignStep,
  copy: runCopyStep,
  review: runReviewStep,
  campaign: runCampaignStep,
  sequence: runSequenceStep,
  extras: runExtrasStep,
};

function jobResult(flow: SalesPageFlow, notes: string[]): FlowJobResult {
  return {
    flowId: flow.id,
    productId: flow.productId,
    status: flow.status,
    steps: readSteps(flow.steps).map(({ key, status, simulated }) => ({ key, status, simulated })),
    notes,
  };
}

const RELAY_NOTE = "El flujo continúa en otra tarea para no superar el tiempo máximo.";

/** Tiempo de la tarea que ejecuta el flujo. `clock` solo lo usan las pruebas. */
export interface FlowBudget {
  startedAt: Date;
  timeoutMs: number;
  clock?: () => Date;
}

/**
 * Ejecuta los pasos pendientes del flujo, en orden, hasta la aprobación, un fallo o el final.
 * Idempotente: reclama el flujo con QUEUED → RUNNING y no repite pasos completados ni omitidos.
 * Con `budget`, si el siguiente paso en su peor caso no cabe en el tiempo que queda, el flujo vuelve a la
 * cola y lo continúa otra tarea (relevo). `deps` solo lo usan las pruebas (proveedor forzado).
 */
export async function runSalesPageFlowStep(ctx: TenantContext, flowId: string, signal: AbortSignal, deps?: RunnerDeps, budget?: FlowBudget): Promise<FlowJobResult> {
  assertCan(ctx, "ai:run");
  const claimed = await db.salesPageFlow.updateMany({ where: { id: flowId, organizationId: ctx.organizationId, status: "QUEUED" }, data: { status: "RUNNING" } });
  if (claimed.count === 0) {
    const current = await loadFlow(ctx, flowId);
    return jobResult(current, ["El flujo ya estaba en curso o terminado: no se repite ningún paso."]);
  }

  const notes: string[] = [];
  let stepsDoneInJob = 0;
  // Todas las escrituras del job son condicionales a RUNNING: si una persona canceló el flujo mientras
  // un paso estaba en curso, no se sobrescribe la cancelación (queda CANCELLED y se devuelve tal cual).
  const whereRunning = { id: flowId, organizationId: ctx.organizationId, status: "RUNNING" as const };
  const stopped = async () => {
    notes.push(CANCELLED_NOTE);
    return jobResult(await loadFlow(ctx, flowId), notes);
  };
  /** Guarda si el flujo sigue en curso; devuelve el flujo actualizado o `null` si ya no lo estaba. */
  const save = async (data: Prisma.SalesPageFlowUpdateManyMutationInput & { steps?: Prisma.InputJsonValue }) => {
    const { count } = await db.salesPageFlow.updateMany({ where: whereRunning, data });
    return count === 0 ? null : loadFlow(ctx, flowId);
  };
  /** Marca el paso y el flujo como fallidos, salvo que el flujo ya no esté en curso (p. ej. cancelado). */
  const fail = async (steps: FlowStep[], key: FlowStepKey, error: string, extra: Partial<FlowStep> = {}) => {
    const next = setStep(steps, key, { ...extra, status: "FAILED", error: error.slice(0, 500), finishedAt: new Date().toISOString() });
    const failed = await db.$transaction(async (tx) => {
      const { count } = await tx.salesPageFlow.updateMany({
        where: whereRunning,
        data: { status: "FAILED", steps: stepsJson(next), error: error.slice(0, 500), simulated: next.some((s) => s.simulated), finishedAt: new Date() },
      });
      if (count === 0) return false;
      await audit(ctx, { action: "sales_page_flow.fail", entityType: "SalesPageFlow", entityId: flowId, riskLevel: 1, metadata: { step: key } }, tx);
      return true;
    });
    notes.push(failed ? error.slice(0, 300) : CANCELLED_NOTE);
    return loadFlow(ctx, flowId);
  };

  for (;;) {
    const flow = await db.salesPageFlow.findFirst({ where: { id: flowId, organizationId: ctx.organizationId } });
    if (!flow) throw new NotFoundError("El flujo");
    if (flow.status !== "RUNNING") {
      notes.push(CANCELLED_NOTE);
      return jobResult(flow, notes);
    }
    const steps = readSteps(flow.steps);
    const step = nextPendingStep(steps);
    if (!step) {
      const finished = await db.$transaction(async (tx) => {
        const { count } = await tx.salesPageFlow.updateMany({
          where: whereRunning,
          data: { status: "SUCCEEDED", error: null, simulated: steps.some((s) => s.simulated), finishedAt: new Date() },
        });
        if (count === 0) return false;
        await audit(ctx, { action: "sales_page_flow.finish", entityType: "SalesPageFlow", entityId: flowId, riskLevel: 1, metadata: { salesPageId: flow.salesPageId } }, tx);
        return true;
      });
      return finished ? jobResult(await loadFlow(ctx, flowId), notes) : stopped();
    }
    if (signal.aborted) return jobResult(await fail(steps, step.key, TIMEOUT_MESSAGE), notes);

    if (budget) {
      const pages = funnelTemplate(getStep(steps, "funnel").value)?.steps.length ?? 1;
      const elapsedMs = (budget.clock?.() ?? new Date()).getTime() - budget.startedAt.getTime();
      if (shouldRelay({ elapsedMs, stepWorstMs: stepWorstCaseMs(step.key, pages), stepsDoneInJob, timeoutMs: budget.timeoutMs })) {
        const relayed = await db.$transaction(async (tx) => {
          // El mensaje del paso siguiente explica la espera en la pantalla del flujo.
          const { count } = await tx.salesPageFlow.updateMany({ where: whereRunning, data: { status: "QUEUED", steps: stepsJson(setStep(steps, step.key, { message: RELAY_NOTE })) } });
          if (count === 0) return false;
          await audit(ctx, { action: "sales_page_flow.relay", entityType: "SalesPageFlow", entityId: flowId, riskLevel: 1, metadata: { step: step.key } }, tx);
          return true;
        });
        if (!relayed) return stopped();
        // Si el encolado falla, el flujo queda en cola sin tarea: la pantalla ofrece «Reanudar».
        await enqueueFlowJob(ctx, flowId, `relay:${step.key}:${flow.updatedAt.getTime()}`);
        notes.push(RELAY_NOTE);
        return jobResult(await loadFlow(ctx, flowId), notes);
      }
    }

    // El aviso de relevo deja de tener sentido en cuanto el paso empieza.
    const running = setStep(steps, step.key, {
      status: "RUNNING", startedAt: new Date().toISOString(), error: undefined,
      ...(step.message === RELAY_NOTE ? { message: undefined } : {}),
    });
    if (!(await save({ steps: stepsJson(running) }))) return stopped();

    let outcome: StepOutcome & { offerId?: string };
    try {
      outcome = await STEP_RUNNERS[step.key]({ ctx, flow, steps: running, deps });
    } catch (error) {
      if (error instanceof AppError) {
        outcome = { status: "FAILED", error: error.message };
      } else {
        await fail(running, step.key, "Error interno durante el paso. Revisa los registros del proceso de trabajo y pulsa «Reanudar».");
        throw error;
      }
    }

    if (outcome.status === "FAILED") {
      const failed = await fail(running, step.key, outcome.error ?? "El paso no se pudo completar.", { agentRunId: outcome.agentRunId, simulated: outcome.simulated ?? false });
      return jobResult(failed, notes);
    }

    const finishedAt = new Date().toISOString();
    let next = setStep(running, step.key, {
      status: outcome.status,
      message: outcome.message,
      agentRunId: outcome.agentRunId,
      simulated: outcome.simulated ?? false,
      // Sin valor no se toca: un paso omitido no borra el tipo de embudo elegido.
      ...(outcome.value !== undefined ? { value: outcome.value } : {}),
      finishedAt: outcome.status === "WAITING" ? undefined : finishedAt,
    });
    for (const extra of outcome.also ?? []) next = setStep(next, extra.key, { status: extra.status, message: extra.message, finishedAt });
    const waiting = outcome.status === "WAITING";
    const saved = await save({
      steps: stepsJson(next),
      simulated: next.some((s) => s.simulated),
      ...(outcome.offerId ? { offerId: outcome.offerId } : {}),
      ...(waiting ? { status: "WAITING_APPROVAL" as const } : {}),
    });
    if (!saved) return stopped();
    stepsDoneInJob += 1;
    if (waiting) {
      notes.push("Esperando la aprobación de la oferta por una persona.");
      return jobResult(saved, notes);
    }
  }
}

/** Paso visible de un flujo, para enlazar a la ejecución del agente. */
export function stepOf(view: Pick<SalesPageFlowView, "steps">, key: FlowStepKey): FlowStep {
  return getStep(view.steps, key);
}
