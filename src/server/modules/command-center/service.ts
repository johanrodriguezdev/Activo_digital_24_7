import "server-only";
import { z } from "zod";
import type { WorkflowEvent } from "@/generated/prisma/client";
import { ProductType } from "@/generated/prisma/enums";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ForbiddenError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import { runAgent, type RunnerDeps } from "@/server/modules/agents/runner";
import type { CoordinatorOutput } from "@/server/modules/agents/definitions/command-coordinator";
import type { Vsl } from "@/server/modules/agents/definitions/vsl-writer";
import { workQueue, agentDesk } from "@/server/modules/dashboard/service";
import { pendingEstimates, getFunnel, setFunnelCheckoutUrl } from "@/server/modules/funnels/service";
import { createScheduledTask, enqueueJob, listScheduledTasks, setScheduledTaskEnabled } from "@/server/modules/jobs/service";
import { getMediaModels, type MediaModelView } from "@/server/modules/media/service";
import { setPrivacyPolicyUrl } from "@/server/modules/organizations/service";
import { createProduct } from "@/server/modules/products/service";
import { startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { publishFunnelPages } from "@/server/modules/sales-pages/publish";
import { advanceWorkflow, budgetField, findWorkflow, isAbandoned, logEvent, stepRows, workflowSpend } from "@/server/modules/workflows/engine";
import type { BuildOutput } from "@/server/modules/workflows/agents/build";
import type { MediaOutput } from "@/server/modules/workflows/agents/media";
import type { ResearchOutput } from "@/server/modules/workflows/agents/research";
import { launchReadiness, type TechOutput } from "@/server/modules/workflows/agents/tech";
import { CHAT_WORKFLOW, LAUNCH_STEPS, LAUNCH_VERSION, LAUNCH_WORKFLOW, latestSteps } from "@/server/modules/workflows/definition";
import { stepInfo } from "@/server/modules/workflows/registry";
import { assertCan, can, type TenantContext } from "@/server/permissions";
import { currency, money, optionalText, requiredText } from "@/server/validation";

/**
 * Centro de mando: la persona escribe lo que quiere, el coordinador lo entiende y propone un plan, y el
 * motor reparte el trabajo. Una conversación es un flujo `chat`; al pulsar «Empezar» se convierte en un
 * lanzamiento. El modelo elige entre acciones cerradas: crear, gastar y publicar los decide la persona.
 */
export const AUTOPILOT_JOB = "crm.qualify-leads";
/** Tope sugerido: en las pruebas reales con DeepSeek un lanzamiento costó unos céntimos. La persona lo cambia. */
export const DEFAULT_BUDGET_USD = "0.50";
const WORKER_LATE_MS = 20_000;

const proposalSchema = z.object({
  productId: z.string().nullable(),
  name: z.string(),
  type: z.enum(ProductType),
  description: z.string(),
  targetAudience: z.string(),
  benefits: z.array(z.string()),
  price: z.string().nullable(),
  currency,
});
export type LaunchProposal = z.infer<typeof proposalSchema>;

function readProposal(input: unknown): LaunchProposal | null {
  const parsed = proposalSchema.safeParse((input as { proposal?: unknown } | null)?.proposal);
  return parsed.success ? parsed.data : null;
}

const messageSchema = z.object({ workflowId: optionalText(64), message: requiredText(2000, "Escribe qué quieres hacer.") });

function assertPerson(ctx: TenantContext) {
  assertCan(ctx, "data:write");
  assertCan(ctx, "ai:run");
  if (ctx.actorType !== "USER") throw new ForbiddenError("El Centro de mando solo atiende a personas.");
}

/** Mensaje de la persona al coordinador. Devuelve la conversación (nueva si no se indica una abierta). */
export async function sendMessage(ctx: TenantContext, raw: unknown, deps?: RunnerDeps): Promise<{ workflowId: string }> {
  assertPerson(ctx);
  const { workflowId: requested, message } = parseInput(messageSchema, raw);
  let chat = requested ? await findWorkflow(ctx, requested) : null;
  if (chat?.definitionKey !== CHAT_WORKFLOW || chat.status !== "PENDING") chat = null;
  if (!chat) {
    const created = await db.workflow.create({
      data: { organizationId: ctx.organizationId, definitionKey: CHAT_WORKFLOW, definitionVersion: LAUNCH_VERSION, goal: message.slice(0, 200), input: {}, budgetUsd: DEFAULT_BUDGET_USD, correlationId: ctx.correlationId, createdById: ctx.userId },
    });
    chat = { ...created, steps: [] };
  }
  const [org, products, queue, desk, active, published, orders, events] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } }),
    db.product.findMany({ where: { organizationId: ctx.organizationId, status: { not: "ARCHIVED" } }, orderBy: { updatedAt: "desc" }, take: 30, select: { id: true, name: true, type: true, price: true, currency: true } }),
    workQueue(ctx, "REAL"),
    agentDesk(ctx),
    db.workflow.count({ where: { organizationId: ctx.organizationId, definitionKey: LAUNCH_WORKFLOW, status: { in: ["RUNNING", "WAITING_APPROVAL"] } } }),
    db.salesPage.count({ where: { organizationId: ctx.organizationId, status: "PUBLISHED" } }),
    db.order.count({ where: { organizationId: ctx.organizationId, dataOrigin: "REAL", status: { in: ["CONFIRMED", "FULFILLED"] } } }),
    db.workflowEvent.findMany({ where: { workflowId: chat.id, type: { in: ["user", "assistant"] } }, orderBy: { id: "desc" }, take: 12 }),
  ]);
  await logEvent(ctx, chat.id, "user", message);
  const result = await runAgent(ctx, "command-coordinator", {
    message, currency: org.currency,
    history: events.reverse().map((e) => ({ role: e.type === "user" ? "USER" : "ASSISTANT", content: e.message })),
    products: products.map((p) => ({ id: p.id, name: p.name.slice(0, 200), type: p.type, price: `${p.price.toString()} ${p.currency}` })),
    business: { activeLaunches: active, pendingApprovals: queue.pendingApprovals, openLeads: queue.openLeads, hotLeads: desk.hotLeadCount, publishedPages: published, paidOrders: orders },
  }, { deps });
  if (result.status !== "SUCCEEDED" || !result.output) {
    await logEvent(ctx, chat.id, "assistant", `No pude procesar tu mensaje: ${result.error ?? "error desconocido"} Inténtalo de nuevo.`);
    return { workflowId: chat.id };
  }
  await applyDecision(ctx, chat.id, result.output, products, org.currency);
  if (result.simulated) await db.workflow.update({ where: { id: chat.id }, data: { simulated: true } });
  return { workflowId: chat.id };
}

async function applyDecision(ctx: TenantContext, chatId: string, out: CoordinatorOutput, products: { id: string; name: string; type: ProductType; price: { toString(): string }; currency: string }[], orgCurrency: string) {
  if (out.action === "LAUNCH_PRODUCT") {
    const known = products.find((p) => p.id === out.productId);
    const proposal: LaunchProposal | null = known
      ? { productId: known.id, name: known.name, type: known.type, description: "", targetAudience: "", benefits: [], price: known.price.toString(), currency: known.currency }
      : out.newProduct ? { productId: null, ...out.newProduct, currency: orgCurrency } : null;
    if (proposal) await db.workflow.update({ where: { id: chatId }, data: { input: { proposal } } });
    await logEvent(ctx, chatId, "assistant", out.reply);
    return;
  }
  await logEvent(ctx, chatId, "assistant", out.reply);
  if (out.action === "QUALIFY_LEADS") {
    await enqueueJob(ctx, AUTOPILOT_JOB, { maxLeads: 20 }, { priority: 7 });
    await logEvent(ctx, chatId, "link.leads", "El agente comercial está clasificando tus prospectos y dejará redactados los mensajes. Tú decides cuáles enviar.");
  } else if (out.action === "FIND_PRODUCTS") {
    const waiting = await db.catalogCandidate.count({ where: { organizationId: ctx.organizationId, status: "NEW" } });
    if (waiting) await enqueueJob(ctx, "dropi.scout-candidates", { onlyNew: true, max: 10 }, { priority: 7 });
    await logEvent(ctx, chatId, "link.products", waiting ? `El buscador está analizando hasta 10 de tus ${waiting} candidatos nuevos.` : "No hay candidatos nuevos en tu catálogo: trae productos de Dropi en Descubrir y los analizo.");
  }
}

const startSchema = z.object({ name: requiredText(160, "Escribe el nombre del producto."), price: money("Escribe el precio de venta."), budgetUsd: budgetField });

/**
 * «Empezar»: la persona confirma producto, precio y tope de gasto. Con ello aprueba por adelantado la
 * oferta a ese precio (si su rol puede aprobar); la publicación se decide al final.
 */
export async function startLaunch(ctx: TenantContext, workflowId: string, raw: unknown): Promise<void> {
  assertPerson(ctx);
  const input = parseInput(startSchema, raw);
  const chat = await findWorkflow(ctx, workflowId);
  const proposal = readProposal(chat.input);
  if (chat.definitionKey !== CHAT_WORKFLOW || !proposal) throw new PolicyError("Cuéntame primero qué quieres vender.");
  // Se reclama la conversación: dos clics no crean dos productos.
  const { count } = await db.workflow.updateMany({ where: { id: workflowId, definitionKey: CHAT_WORKFLOW, status: "PENDING" }, data: { status: "RUNNING" } });
  if (!count) throw new PolicyError("Este lanzamiento ya empezó.");
  try {
    let productId = proposal.productId;
    if (!productId) {
      const product = await createProduct(ctx, { name: input.name, type: proposal.type, price: input.price, currency: proposal.currency, description: proposal.description, targetAudience: proposal.targetAudience, benefits: proposal.benefits.join("\n") });
      productId = product.id;
      // Si algo falla después, el reintento usa este producto.
      await db.workflow.update({ where: { id: workflowId }, data: { productId, input: { proposal: { ...proposal, productId, name: input.name, price: input.price } } } });
    }
    const product = await db.product.findFirstOrThrow({ where: { id: productId, organizationId: ctx.organizationId }, select: { name: true } });
    const { flowId, existing } = await startSalesPageFlow(ctx, { productId }, { enqueue: false });
    const running = existing && await db.workflowStep.findFirst({ where: { organizationId: ctx.organizationId, key: "build", input: { path: ["flowId"], equals: flowId }, workflow: { status: { in: ["RUNNING", "WAITING_APPROVAL", "FAILED"] } } } });
    if (running) throw new ValidationError(`«${product.name}» ya tiene un lanzamiento en marcha.`);
    await db.$transaction(async (tx) => {
      await tx.workflow.update({
        where: { id: workflowId },
        data: { definitionKey: LAUNCH_WORKFLOW, goal: `Lanzar «${product.name}»`, productId, budgetUsd: input.budgetUsd, input: { proposal: { ...proposal, productId }, productId, productName: product.name, flowId } },
      });
      await tx.workflowStep.createMany({ data: stepRows(ctx, workflowId).map((s) => (s.key === "build" ? { ...s, input: { productId: productId!, flowId } } : s)) });
      await logEvent(ctx, workflowId, "assistant", "En marcha. Los agentes ya están trabajando; puedes cerrar esta página y volver cuando quieras.", null, tx);
      await audit(ctx, { action: "workflow.start", entityType: "Workflow", entityId: workflowId, riskLevel: 1, metadata: { productId, budgetUsd: input.budgetUsd } }, tx);
    });
  } catch (error) {
    await db.workflow.updateMany({ where: { id: workflowId, definitionKey: CHAT_WORKFLOW }, data: { status: "PENDING" } });
    throw error;
  }
  await advanceWorkflow(ctx, workflowId);
}

const approveSchema = z.object({ checkoutUrl: optionalText(2000), privacyPolicyUrl: optionalText(2000) });

/** «Aprobar y publicar»: pone los enlaces que da la persona y publica con las reglas de siempre. */
export async function approveLaunch(ctx: TenantContext, workflowId: string, raw: unknown): Promise<string> {
  assertPerson(ctx);
  const { checkoutUrl, privacyPolicyUrl } = parseInput(approveSchema, raw);
  const workflow = await findWorkflow(ctx, workflowId);
  if (workflow.status !== "WAITING_APPROVAL") throw new PolicyError("Este lanzamiento no está esperando tu aprobación.");
  const steps = latestSteps(workflow.steps);
  const build = steps.get("build")?.output as BuildOutput | undefined;
  if (!build) throw new PolicyError("Falta el resultado del constructor.");
  const needed = await launchReadiness(ctx, build.funnelId);
  if (needed.needsCheckout && !checkoutUrl) throw new ValidationError("Revisa los campos marcados.", { checkoutUrl: ["Pega el enlace donde te van a pagar o hacer el pedido."] });
  if (needed.needsPrivacy && !privacyPolicyUrl) throw new ValidationError("Revisa los campos marcados.", { privacyPolicyUrl: ["Pega el enlace https de tu política de privacidad."] });
  if (privacyPolicyUrl) await setPrivacyPolicyUrl(ctx, { privacyPolicyUrl });
  if (checkoutUrl) await setFunnelCheckoutUrl(ctx, build.funnelId, { checkoutUrl });
  const ready = await launchReadiness(ctx, build.funnelId);
  const missing = [...(ready.needsCheckout ? ["Falta el enlace de pago."] : []), ...(ready.needsPrivacy ? ["Falta la política de privacidad."] : []), ...ready.problems];
  if (missing.length) throw new PolicyError(`Todavía no se puede publicar. ${missing.slice(0, 3).join(" ")}${missing.length > 3 ? ` Y ${missing.length - 3} más.` : ""}`);

  const outcome = await publishFunnelPages(ctx, build.funnelId);
  const message = outcome.pending ? `${outcome.published} páginas publicadas y ${outcome.pending} pendientes de que alguien con permiso las apruebe.` : "¡Publicado! Tu página ya está en línea. Comparte el enlace o úsalo en tus anuncios.";
  await db.$transaction(async (tx) => {
    const { count } = await tx.workflow.updateMany({ where: { id: workflowId, status: "WAITING_APPROVAL" }, data: { status: "COMPLETED", finishedAt: new Date() } });
    if (!count) return;
    await tx.workflowStep.updateMany({ where: { workflowId, key: "review", status: "WAITING_APPROVAL" }, data: { status: "COMPLETED", finishedAt: new Date() } });
    await logEvent(ctx, workflowId, "assistant", message, "review", tx);
    await audit(ctx, { action: "workflow.approve", entityType: "Workflow", entityId: workflowId, riskLevel: 2, metadata: { ...outcome } }, tx);
  });
  return message;
}

/** Piloto automático: el agente comercial revisa los prospectos cada hora. No envía mensajes. */
export async function setAutopilot(ctx: TenantContext, enabled: boolean) {
  const task = (await listScheduledTasks(ctx)).find((t) => t.jobType === AUTOPILOT_JOB);
  if (task) await setScheduledTaskEnabled(ctx, task.id, enabled);
  else if (enabled) await createScheduledTask(ctx, { name: "Agente comercial", jobType: AUTOPILOT_JOB, intervalMinutes: 60, maxLeads: 10 });
}

// --- Vista ---

export interface StepView { key: string; name: string; task: string; status: string; revision: number; message: string | null; error: string | null }

export interface CommandCenterView {
  id: string;
  isChat: boolean;
  goal: string;
  status: string;
  simulated: boolean;
  error: string | null;
  productId: string | null;
  proposal: LaunchProposal | null;
  budgetUsd: string;
  spentUsd: string;
  steps: StepView[];
  messages: Pick<WorkflowEvent, "id" | "type" | "message" | "createdAt">[];
  log: Pick<WorkflowEvent, "id" | "type" | "stepKey" | "message" | "createdAt">[];
  /** Hay trabajo: la pantalla se actualiza sola. */
  live: boolean;
  /** Tarea en cola sin que nadie la recoja: el proceso de trabajo está parado. */
  workerStopped: boolean;
  canRetry: boolean;
  result: LaunchResult | null;
}

export interface LaunchResult {
  research: ResearchOutput | null;
  vsl: Vsl | null;
  media: MediaOutput | null;
  build: BuildOutput;
  pages: { id: string; title: string; kind: string; status: string; path: string }[];
  tech: TechOutput;
  /** Estimaciones de la IA que conviene confirmar. */
  estimates: number;
  mediaModels: Record<"IMAGE" | "VIDEO", MediaModelView>;
  assets: { id: string; taskClass: string; prompt: string; status: string; simulated: boolean; hasFile: boolean; error: string | null }[];
}

async function launchResult(ctx: TenantContext, workflowId: string, outputs: Map<string, unknown>): Promise<LaunchResult | null> {
  const build = outputs.get("build") as BuildOutput | undefined;
  if (!build) return null;
  const funnel = await db.funnel.findFirst({ where: { id: build.funnelId, organizationId: ctx.organizationId }, select: { id: true } });
  if (!funnel) return null;
  const [org, tech, detail, assets, mediaModels] = await Promise.all([
    db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { slug: true } }),
    launchReadiness(ctx, build.funnelId),
    getFunnel(ctx, build.funnelId),
    db.mediaAsset.findMany({ where: { workflowId, organizationId: ctx.organizationId }, orderBy: { createdAt: "desc" }, take: 60 }),
    getMediaModels(ctx),
  ]);
  return {
    build, tech, mediaModels,
    research: (outputs.get("research") as ResearchOutput | undefined) ?? null,
    vsl: (outputs.get("copy") as Vsl | undefined) ?? null,
    media: (outputs.get("media") as MediaOutput | undefined) ?? null,
    pages: detail.pages.map((p) => ({ id: p.id, title: p.title, kind: p.kind, status: p.status, path: `/p/${org.slug}/${p.slug}` })),
    estimates: pendingEstimates(detail),
    assets: assets.map((a) => ({ id: a.id, taskClass: a.taskClass, prompt: a.prompt, status: a.status, simulated: a.simulated, hasFile: Boolean(a.storageKey), error: a.error })),
  };
}

export async function getCommandCenter(ctx: TenantContext, workflowId: string): Promise<CommandCenterView> {
  assertCan(ctx, "data:read");
  const workflow = await findWorkflow(ctx, workflowId);
  const [events, spent, lateJobs] = await Promise.all([
    db.workflowEvent.findMany({ where: { workflowId }, orderBy: { id: "desc" }, take: 120 }),
    workflowSpend(workflowId),
    workerIsStopped(ctx),
  ]);
  events.reverse();
  const latest = latestSteps(workflow.steps);
  const isMessage = (e: WorkflowEvent) => e.type === "user" || e.type === "assistant" || e.type.startsWith("link.");
  const outputs = new Map([...latest].filter(([, s]) => s.status === "COMPLETED").map(([key, s]) => [key, s.output as unknown]));
  const showResult = workflow.status === "WAITING_APPROVAL" || workflow.status === "COMPLETED";
  const result = showResult ? await launchResult(ctx, workflowId, outputs) : null;
  const generating = result?.assets.some((a) => a.status === "PENDING" || a.status === "RUNNING") ?? false;
  return {
    id: workflow.id, isChat: workflow.definitionKey === CHAT_WORKFLOW, goal: workflow.goal, status: workflow.status, simulated: workflow.simulated, error: workflow.error,
    productId: workflow.productId,
    proposal: workflow.definitionKey === CHAT_WORKFLOW ? readProposal(workflow.input) : null,
    budgetUsd: workflow.budgetUsd.toFixed(2), spentUsd: spent.toFixed(4),
    steps: latest.size ? LAUNCH_STEPS.map(({ key }) => {
      const step = latest.get(key)!;
      const last = events.findLast((e) => e.stepKey === key && e.type !== "assistant" && e.type !== "step.fail");
      return { key, ...stepInfo(key), status: step.status, revision: step.revision, message: step.status === "PENDING" ? null : last?.message ?? null, error: step.status === "FAILED" ? step.error : null };
    }) : [],
    messages: events.filter(isMessage).map(({ id, type, message, createdAt }) => ({ id, type, message, createdAt })),
    log: events.filter((e) => !isMessage(e)).map(({ id, type, stepKey, message, createdAt }) => ({ id, type, stepKey, message, createdAt })).slice(-30).reverse(),
    live: workflow.status === "RUNNING" || generating,
    workerStopped: (workflow.status === "RUNNING" || generating) && lateJobs,
    canRetry: can(ctx, "data:write") && can(ctx, "ai:run") && (workflow.status === "FAILED" || (workflow.status === "RUNNING" && [...latest.values()].some((s) => (s.key === "build" && s.status === "WAITING_APPROVAL") || isAbandoned(s)))),
    result,
  };
}

/** Hay tareas vencidas y ninguna en curso: nadie está trabajando la cola. */
async function workerIsStopped(ctx: TenantContext, now = new Date()): Promise<boolean> {
  const [late, running] = await Promise.all([
    db.job.count({ where: { organizationId: ctx.organizationId, status: "PENDING", runAt: { lt: new Date(now.getTime() - WORKER_LATE_MS) } } }),
    db.job.count({ where: { status: "RUNNING" } }),
  ]);
  return late > 0 && running === 0;
}

/** Conversación o lanzamiento que se abre por defecto, y los últimos lanzamientos. */
export async function commandCenterIndex(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  const [launches, chat, schedules] = await Promise.all([
    db.workflow.findMany({ where: { organizationId: ctx.organizationId, definitionKey: LAUNCH_WORKFLOW }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, goal: true, status: true, updatedAt: true } }),
    db.workflow.findFirst({ where: { organizationId: ctx.organizationId, definitionKey: CHAT_WORKFLOW, status: "PENDING", createdById: ctx.userId }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true } }),
    listScheduledTasks(ctx),
  ]);
  const active = launches.find((l) => l.status === "WAITING_APPROVAL" || l.status === "RUNNING" || l.status === "FAILED");
  return { launches, defaultId: active?.id ?? chat?.id ?? null, autopilot: schedules.some((t) => t.jobType === AUTOPILOT_JOB && t.enabled), waiting: launches.filter((l) => l.status === "WAITING_APPROVAL").length };
}
