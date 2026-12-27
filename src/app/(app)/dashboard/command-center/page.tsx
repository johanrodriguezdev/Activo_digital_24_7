import type { Metadata } from "next";
import Link from "next/link";
import clsx from "clsx";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm, CheckboxField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, LinkButton, Notice, PageHeader, SimulatedBadge, StepList, type StepState, type Tone } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import { commandCenterIndex, DEFAULT_BUDGET_USD, getCommandCenter, type CommandCenterView } from "@/server/modules/command-center/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { ImageUpload } from "../../productos/[id]/image-upload";
import { cancelLaunchAction, retryLaunchAction, setAutopilotAction, startLaunchAction } from "./actions";
import { RequestBox } from "./request-box";
import { ResultPreview } from "./result";

export const metadata: Metadata = { title: "Centro de mando" };

const STATUS_TONE: Record<string, Tone> = { RUNNING: "blue", WAITING_APPROVAL: "yellow", COMPLETED: "green", FAILED: "red", CANCELLED: "gray", PENDING: "gray" };
const STEP_STATE: Record<string, StepState> = { PENDING: "PENDING", RUNNING: "RUNNING", WAITING_APPROVAL: "WAITING", COMPLETED: "SUCCEEDED", FAILED: "FAILED", SKIPPED: "SKIPPED", CANCELLED: "SKIPPED" };
const LINKS: Record<string, { href: string; label: string }> = {
  "link.leads": { href: "/prospectos", label: "Ver prospectos" },
  "link.products": { href: "/productos/descubrir", label: "Abrir Descubrir" },
};

function Messages({ view }: { view: CommandCenterView }) {
  return (
    <ol aria-label="Conversación" className="flex flex-col gap-3">
      {view.messages.map((m) => {
        const mine = m.type === "user";
        const link = LINKS[m.type];
        return (
          <li key={m.id} className={clsx("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm/6 whitespace-pre-line [overflow-wrap:anywhere]", mine ? "self-end bg-brand-600 text-white" : "self-start bg-slate-100 text-slate-800")}>
            <span className="sr-only">{mine ? "Tú: " : "Coordinador: "}</span>
            {m.message}
            {link ? <> <Link href={link.href} className="font-medium text-brand-700 underline underline-offset-2">{link.label}</Link></> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** «120000» → «120.000», como lo escribe la persona. Con decimales se deja igual. */
const groupThousands = (price: string) => (Number.isInteger(Number(price)) ? String(Number(price)).replace(/\B(?=(\d{3})+$)/g, ".") : price);

function PhotoCard({ productId, workflowId }: { productId: string; workflowId: string }) {
  return (
    <Card title="Falta la foto del producto" description="Súbela aquí y se coloca sola en la página de venta. Es lo que más ayuda a vender.">
      <ImageUpload productId={productId} workflowId={workflowId} />
    </Card>
  );
}

function PlanCard({ view }: { view: CommandCenterView }) {
  const proposal = view.proposal!;
  const changed = proposal.currentPrice && proposal.price && Number(proposal.currentPrice) !== Number(proposal.price);
  const priceHint = changed ? `Hoy está a ${formatMoney(proposal.currentPrice!, proposal.currency)}. Al empezar se cambia.` : proposal.price ? undefined : "Lo decides tú: la IA no pone precios.";
  return (
    <Card title="Plan del lanzamiento" description="Investigación, oferta, páginas de venta, guion de video, anuncios y mensajes de seguimiento.">
      <ActionForm action={startLaunchAction.bind(null, view.id)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {proposal.productId ? (
          <>
            <input type="hidden" name="name" value={proposal.name} />
            <p className="text-sm/6 font-medium text-slate-900 sm:col-span-2">{proposal.name}</p>
          </>
        ) : (
          <div className="sm:col-span-2"><TextField name="name" label="Producto" defaultValue={proposal.name} maxLength={160} required /></div>
        )}
        <TextField name="price" label={`Precio de venta (${proposal.currency})`} defaultValue={proposal.price ? groupThousands(proposal.price) : null} inputMode="decimal" hint={priceHint} required />
        <TextField name="budgetUsd" label="Tope de gasto en IA (USD)" defaultValue={DEFAULT_BUDGET_USD} inputMode="decimal" hint="Si se alcanza, los agentes se detienen y te avisan." required />
        {proposal.type === "PHYSICAL" ? (
          <div className="sm:col-span-2"><CheckboxField name="cashOnDelivery" label="Vender con pago contra entrega" defaultChecked={proposal.cashOnDelivery} hint="La página toma el pedido y el cliente paga al recibir. No necesitas enlace de pago." /></div>
        ) : null}
        <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs/5 text-pretty text-slate-500">Al empezar apruebas la oferta a este precio. Publicar lo decides al final.</p>
          <SubmitButton pendingText="Empezando…">Empezar</SubmitButton>
        </div>
      </ActionForm>
    </Card>
  );
}

export default async function CommandCenterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const requested = param(await searchParams, "id");
  const index = await commandCenterIndex(tenant);
  const id = requested === "nueva" ? null : requested ?? index.defaultId;
  const view = id ? await getCommandCenter(tenant, id) : null;
  const canAct = can(tenant, "data:write") && can(tenant, "ai:run");
  const open = view?.isChat && view.status === "PENDING";

  return (
    <>
      <PageHeader
        title="Centro de mando"
        description="Escribe lo que quieres lograr. Los agentes hacen el trabajo y tú apruebas el resultado."
        actions={view ? <LinkButton href="/dashboard/command-center?id=nueva" variant="secondary">Nueva petición</LinkButton> : undefined}
      />
      <AutoRefresh active={view?.live ?? false} />
      {view?.workerStopped ? <div className="mb-4"><Notice tone="yellow" title="Los agentes están parados">Hay trabajo en cola y nadie lo recoge. Abre una terminal en la carpeta del proyecto y ejecuta <code>npm run app</code>.</Notice></div> : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-5 xl:col-span-2">
          {view ? (
            <Card title={view.goal} actions={<><SimulatedBadge simulated={view.simulated} />{view.isChat ? null : <Badge dot tone={STATUS_TONE[view.status] ?? "gray"}>{label("workflowStatus", view.status)}</Badge>}</>}>
              <Messages view={view} />
              {open && canAct ? <div className="mt-5 border-t border-slate-100 pt-5"><RequestBox workflowId={view.id} label="Responder" rows={2} /></div> : null}
            </Card>
          ) : canAct ? (
            <Card title="¿Qué hacemos hoy?">
              <RequestBox />
              <p className="mt-3 text-[13px]/5 text-slate-500">También puedes pedir «busca productos para vender» o «atiende a mis prospectos».</p>
            </Card>
          ) : <Notice tone="blue">Tu rol solo permite ver. Pide a una persona administradora que lance el trabajo.</Notice>}
          {open && view.proposal && canAct ? <PlanCard view={view} /> : null}
          {view?.needsPhoto && view.productId && can(tenant, "data:write") ? <PhotoCard productId={view.productId} workflowId={view.id} /> : null}
          {view?.result ? <ResultPreview view={view} result={view.result} canAct={canAct} /> : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          {view?.steps.length ? (
            <Card title="Equipo de agentes" description={`Gasto: ${view.spentUsd} de ${view.budgetUsd} USD`}>
              <StepList label="Pasos del lanzamiento" steps={view.steps.map((s) => ({ key: s.key, title: s.name, state: STEP_STATE[s.status] ?? "PENDING", stateLabel: label("workflowStepStatus", s.status), message: s.message ?? s.task, error: s.error }))} />
              {canAct && view.canRetry ? (
                <ActionForm action={retryLaunchAction.bind(null, view.id)} className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4">
                  <TextField name="budgetUsd" label="Tope de gasto en IA (USD)" defaultValue={view.budgetUsd} inputMode="decimal" />
                  <div className="flex justify-end"><SubmitButton pendingText="Reintentando…">Reintentar</SubmitButton></div>
                </ActionForm>
              ) : null}
              {canAct && ["RUNNING", "FAILED", "WAITING_APPROVAL"].includes(view.status) ? (
                <ActionForm action={cancelLaunchAction.bind(null, view.id)} className="mt-3 flex justify-end" confirmMessage="Los agentes dejarán de trabajar en este lanzamiento. Lo creado queda en borrador." confirmLabel="Cancelar lanzamiento">
                  <SubmitButton variant="ghost" size="sm" pendingText="Cancelando…">Cancelar lanzamiento</SubmitButton>
                </ActionForm>
              ) : null}
            </Card>
          ) : null}
          {view?.log.length ? (
            <Card title="Actividad en vivo">
              <ol className="flex max-h-80 flex-col gap-2.5 overflow-y-auto" aria-live="polite">
                {view.log.map((e) => (
                  <li key={e.id} className="text-[13px]/5">
                    <span className={clsx("block [overflow-wrap:anywhere]", e.type === "step.fail" ? "text-red-700" : "text-slate-700")}>{e.message}</span>
                    <span className="text-xs text-slate-500">{formatDateTime(e.createdAt)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}
          <Card title="Piloto automático" actions={<Badge dot tone={index.autopilot ? "green" : "gray"}>{index.autopilot ? "Activo" : "En pausa"}</Badge>}>
            <p className="text-[13px]/5 text-slate-600">Cada hora clasifica a tus prospectos nuevos y deja redactado el mensaje para los interesados. Tú decides cuáles enviar.</p>
            {can(tenant, "jobs:manage") ? (
              <ActionForm action={setAutopilotAction.bind(null, !index.autopilot)} className="mt-3 flex justify-end">
                <SubmitButton variant="secondary" size="sm">{index.autopilot ? "Pausar" : "Activar"}</SubmitButton>
              </ActionForm>
            ) : null}
          </Card>
          {index.launches.length ? (
            <Card title="Lanzamientos">
              <ul className="-my-1 flex flex-col">
                {index.launches.map((l) => (
                  <li key={l.id}>
                    <Link href={`/dashboard/command-center?id=${l.id}`} aria-current={l.id === view?.id ? "page" : undefined} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm text-slate-900 hover:bg-slate-50">
                      <span className="min-w-0 truncate">{l.goal}</span>
                      <Badge dot tone={STATUS_TONE[l.status] ?? "gray"}>{label("workflowStatus", l.status)}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  );
}
