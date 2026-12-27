import Link from "next/link";
import { Check } from "lucide-react";
import { ActionForm, Disclosure, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { SalesPageView } from "@/components/sales-page-view";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, LinkButton, Notice } from "@/components/ui";
import { label } from "@/lib/labels";
import type { CommandCenterView, LaunchResult } from "@/server/modules/command-center/service";
import { answerQuestionsAction, approveLaunchAction, confirmEstimatesAction, requestAdjustmentsAction, requestMediaAction } from "./actions";
import { PagePreview } from "./page-preview";

const CHECK_TONE = { OK: "green", NEEDED: "yellow", MANUAL: "gray" } as const;
const CHECK_LABEL = { OK: "Listo", NEEDED: "Falta", MANUAL: "Aparte" } as const;

function MediaSlot({ workflowId, taskClass, index, prompt, result, canAct }: { workflowId: string; taskClass: "IMAGE" | "VIDEO"; index: number; prompt: string; result: LaunchResult; canAct: boolean }) {
  const asset = result.assets.find((a) => a.taskClass === taskClass && a.prompt === prompt);
  const model = result.mediaModels[taskClass];
  const noun = taskClass === "IMAGE" ? "imagen" : "video";
  const busy = asset?.status === "PENDING" || asset?.status === "RUNNING";
  return (
    <div className="flex flex-col gap-2">
      {asset?.hasFile && taskClass === "IMAGE" ? (
        // eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por /api/media
        <img src={`/api/media/${asset.id}`} alt={`Imagen generada del anuncio ${index + 1}`} className="max-h-72 w-full rounded-lg object-contain ring-1 ring-slate-200" />
      ) : asset?.hasFile ? (
        <video src={`/api/media/${asset.id}`} controls preload="metadata" className="max-h-72 w-full rounded-lg bg-slate-900" />
      ) : asset?.simulated ? (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs/5 text-slate-600">Vista simulada, sin archivo: falta REPLICATE_API_TOKEN en .env para generar {taskClass === "IMAGE" ? "imágenes" : "videos"} de verdad.</p>
      ) : null}
      {asset?.status === "FAILED" ? <p className="text-xs/5 text-red-700">{asset.error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={prompt} label="Copiar prompt" />
        {busy ? <Badge dot tone="blue">Generando…</Badge> : canAct && !model.problem && !asset?.simulated ? (
          <ActionForm action={requestMediaAction} confirmMessage={model.simulated ? undefined : `Vas a generar 1 ${noun} con ${model.model}. Precio registrado: ${model.priceUsd} USD.`} confirmLabel="Generar">
            <input type="hidden" name="workflowId" value={workflowId} />
            <input type="hidden" name="taskClass" value={taskClass} />
            <input type="hidden" name="index" value={index} />
            <SubmitButton variant="secondary" size="sm" pendingText="Pidiendo…">{model.simulated ? `Simular ${noun}` : `${asset?.hasFile ? "Otra" : "Generar"} ${noun} · ${model.priceUsd} USD`}</SubmitButton>
          </ActionForm>
        ) : null}
      </div>
      {model.problem ? <p className="text-xs/5 text-slate-500">{model.problem}</p> : null}
    </div>
  );
}

/** Ruta hasta recibir pedidos: qué está hecho y, destacado, lo siguiente que depende de la persona. */
function SellingPath({ steps }: { steps: LaunchResult["path"] }) {
  const next = steps.find((s) => !s.done);
  return (
    <Card title="Qué falta para vender" description={`${steps.filter((s) => s.done).length} de ${steps.length} listos`}>
      <ol className="flex flex-col divide-y divide-slate-100">
        {steps.map((s) => (
          <li key={s.key} aria-current={s === next ? "step" : undefined} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
            <span aria-hidden className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full ${s.done ? "bg-emerald-600 text-white" : s === next ? "ring-2 ring-brand-600" : "ring-1 ring-slate-300"}`}>{s.done ? <Check className="size-3" strokeWidth={3} /> : null}</span>
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-medium text-slate-900">{s.title}<span className="sr-only">{s.done ? " (listo)" : " (pendiente)"}</span></p>
              <p className="text-[13px]/5 text-slate-600">{s.detail}</p>
            </div>
            {s.href ? <LinkButton href={s.href} target={s.newTab ? "_blank" : undefined} variant={s === next ? "primary" : "secondary"} size="sm">{s.linkLabel}</LinkButton> : null}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Vista previa final: páginas, video, anuncios, lo que falta y la decisión de la persona. */
export function ResultPreview({ view, result, canAct }: { view: CommandCenterView; result: LaunchResult; canAct: boolean }) {
  const { tech, vsl, media, research } = result;
  const waiting = view.status === "WAITING_APPROVAL";
  return (
    <div className="flex flex-col gap-5">
      <SellingPath steps={result.path} />
      {waiting && canAct && result.questions.length ? (
        <Card title="Tus compradores preguntarán esto" description="No está en la ficha y la IA no lo inventa. Responde lo que sepas: se guarda en el producto y los agentes reescriben la página.">
          <ActionForm action={answerQuestionsAction.bind(null, view.id)} className="flex flex-col gap-3">
            {result.questions.map((q, i) => <TextField key={q} name={`answer${i}`} label={q} maxLength={300} />)}
            <div className="flex justify-end"><SubmitButton pendingText="Guardando…">Guardar y mejorar la página</SubmitButton></div>
          </ActionForm>
        </Card>
      ) : null}
      <Card title={waiting ? "Tu lanzamiento está listo para revisar" : "Resultado"} description={waiting ? "Mira las páginas y decide. Nada se publica hasta que lo apruebes." : undefined}>
        {result.preview ? (
          <div className="mb-5">
            <PagePreview>
              <SalesPageView
                title={result.preview.page.title}
                offer={result.preview.offer}
                design={result.preview.page.design}
                kind={result.preview.page.kind}
                brand={result.preview.page.organization.name}
                privacyPolicyUrl={result.preview.page.organization.privacyPolicyUrl}
                sections={result.preview.page.sections.filter((s) => s.enabled)}
                productImageSrc={(assetId) => `/api/archivos/${encodeURIComponent(assetId)}`}
              />
            </PagePreview>
          </div>
        ) : null}
        <ul className="divide-y divide-slate-100 rounded-xl text-sm ring-1 ring-slate-200">
          {result.pages.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium text-slate-900 [overflow-wrap:anywhere]">{p.title}</p>
                <p className="text-xs/5 text-slate-500">{label("salesPageKind", p.kind)} · {label("salesPageStatus", p.status)}</p>
              </div>
              <div className="flex gap-2">
                <LinkButton href={p.status === "PUBLISHED" ? p.path : `/vista-previa/paginas/${p.id}`} target="_blank" variant="secondary" size="sm">{p.status === "PUBLISHED" ? "Abrir" : "Ver página"}</LinkButton>
                <LinkButton href={`/paginas/${p.id}`} variant="ghost" size="sm">Editar</LinkButton>
              </div>
            </li>
          ))}
        </ul>
        {tech.problems.length && waiting ? (
          <div className="mt-4"><Notice tone="yellow" title="Antes de publicar"><ul className="list-disc pl-4">{tech.problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul></Notice></div>
        ) : null}
        {result.estimates && waiting ? (
          <div className="mt-4">
            <Notice tone="yellow" title="Datos que la IA estimó">
              <ul className="list-disc pl-4">
                {result.estimateList.map((e, i) => <li key={i}>{e.text} <Link href={`/paginas/${e.pageId}`} className="font-medium underline underline-offset-2">Corregir</Link></li>)}
              </ul>
              {canAct ? <ActionForm action={confirmEstimatesAction.bind(null, view.id)} className="mt-3"><SubmitButton variant="secondary" size="sm" pendingText="Confirmando…">Son correctos</SubmitButton></ActionForm> : null}
            </Notice>
          </div>
        ) : null}
        <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {tech.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2 text-[13px]/5 text-slate-600">
              <Badge dot tone={CHECK_TONE[c.status]}>{CHECK_LABEL[c.status]}</Badge>
              <span><span className="font-medium text-slate-900">{c.label}.</span> {c.detail}</span>
            </li>
          ))}
        </ul>
        {waiting && canAct ? (
          <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5">
            <ActionForm action={approveLaunchAction.bind(null, view.id)} className="flex flex-col gap-3" confirmMessage="Se publicarán las páginas de este lanzamiento y cualquiera con el enlace podrá verlas." confirmLabel="Publicar">
              {tech.needsCheckout && !tech.cashOnDelivery ? <TextField name="checkoutUrl" type="url" label="Enlace de pago o de pedido" placeholder="https://" hint="Donde te pagan o te escriben para comprar: Hotmart, Mercado Pago, WhatsApp…" required /> : null}
              {tech.needsPrivacy ? (
                <>
                  <TextField name="privacyContactEmail" type="email" label="Correo para temas de datos personales" maxLength={320} hint="El formulario recoge datos y la ley pide una política. Con este correo, que será público, la app publica una básica. No sustituye la revisión de un abogado." />
                  <TextField name="privacyContactAddress" label="Domicilio del negocio (opcional)" maxLength={300} hint="También será público." />
                  <Disclosure summary="Ya tengo mi propia política">
                    <TextField name="privacyPolicyUrl" type="url" label="Enlace a tu política de privacidad" placeholder="https://" />
                  </Disclosure>
                </>
              ) : null}
              <div className="flex justify-end"><SubmitButton pendingText="Publicando…">Aprobar y publicar</SubmitButton></div>
            </ActionForm>
            <Disclosure summary="Solicitar ajustes">
              <ActionForm action={requestAdjustmentsAction.bind(null, view.id)} className="flex flex-col gap-3">
                <SelectField name="target" label="¿Qué cambiamos?" options={[{ value: "PAGES", label: "Textos de las páginas" }, { value: "VIDEO", label: "Guion del video" }, { value: "ALL", label: "Las dos cosas" }]} />
                <TextAreaField name="feedback" label="Cuéntame el cambio" maxLength={1000} placeholder="Ej.: Un tono más cercano y habla más de quienes nunca han cosido." required />
                <div className="flex justify-end"><SubmitButton variant="secondary" pendingText="Enviando…">Pedir ajustes</SubmitButton></div>
              </ActionForm>
            </Disclosure>
          </div>
        ) : null}
      </Card>

      {media ? (
        <Card title="Anuncios" description="Borradores para Meta, en pausa y sin presupuesto. Los publicas tú." actions={media.metaAds ? <CopyButton text={JSON.stringify(media.metaAds, null, 2)} label="Copiar JSON para Meta Ads" /> : undefined}>
          {media.images.length ? (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {media.images.map((image, i) => (
                <li key={image.prompt} className="flex flex-col justify-between gap-3 rounded-xl p-3 ring-1 ring-slate-200">
                  <p className="text-sm/5 text-slate-900">{image.hook}</p>
                  <MediaSlot workflowId={view.id} taskClass="IMAGE" index={i} prompt={image.prompt} result={result} canAct={canAct} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-600">El embudo no generó anuncios.</p>}
        </Card>
      ) : null}

      {vsl ? (
        <Card title="Guion del video de venta" description={vsl.promise} actions={<CopyButton text={[vsl.hook, ...vsl.scenes.map((s) => `${s.label} (${s.seconds} s)\nVoz: ${s.voiceover}\nImagen: ${s.visual}`), vsl.callToAction].join("\n\n")} label="Copiar guion" />}>
          <Disclosure summary={`Ver las ${vsl.scenes.length} escenas`}>
            <ol className="flex flex-col gap-4 p-4">
              {vsl.scenes.map((s, i) => (
                <li key={i} className="text-sm/6 text-slate-700">
                  <p className="font-medium text-slate-900">{s.label} · {s.seconds} s</p>
                  <p>{s.voiceover}</p>
                  <p className="text-[13px]/5 text-slate-500">Se ve: {s.visual}</p>
                  {media?.videoPrompts[i] ? <div className="mt-2"><MediaSlot workflowId={view.id} taskClass="VIDEO" index={i} prompt={media.videoPrompts[i].prompt} result={result} canAct={canAct} /></div> : null}
                </li>
              ))}
            </ol>
          </Disclosure>
        </Card>
      ) : null}

      {research ? (
        <Card title="Lo que encontró el investigador" description="Son hipótesis de la IA, no datos de mercado: valídalas con clientes reales.">
          <p className="text-sm/6 text-slate-700">{research.summary}</p>
          <div className="mt-3">
            <Disclosure summary="Dolores, competencia y ángulos">
              <div className="grid grid-cols-1 gap-4 p-4 text-sm/6 text-slate-700 md:grid-cols-3">
                <div><p className="font-medium text-slate-900">Dolores</p><ul className="list-disc pl-4">{research.pains.map((p) => <li key={p}>{p}</li>)}</ul></div>
                <div><p className="font-medium text-slate-900">Alternativas</p><ul className="list-disc pl-4">{research.competitors.map((c) => <li key={c.alternative}>{c.alternative}: {c.weakness}</li>)}</ul></div>
                <div><p className="font-medium text-slate-900">Ángulos</p><ul className="list-disc pl-4">{research.angles.map((a) => <li key={a.name}>{a.name}: {a.message}</li>)}</ul></div>
              </div>
            </Disclosure>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
