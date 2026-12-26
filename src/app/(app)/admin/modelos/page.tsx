import type { Metadata } from "next";
import Link from "next/link";
import { Route, Settings } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, Notice, PageHeader } from "@/components/ui";
import { label } from "@/lib/labels";
import { getModelRouting, routeProviders } from "@/server/modules/admin/model-routes";
import { getMediaModels } from "@/server/modules/media/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { deleteModelRouteAction, saveMediaModelAction, saveModelRouteAction } from "../actions";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Modelos de IA" };

const HELP = {
  BULK_TEXT: "Investigar, clasificar prospectos y candidatos, y diseñar páginas. Conviene un modelo barato.",
  REASONING: "Estrategia de oferta, embudos, revisión de afirmaciones y análisis de resultados.",
  COPY: "Páginas de venta, anuncios, conversaciones y mensajes de seguimiento.",
} as const;

const ORDER = ["Principal", "Respaldo 1", "Respaldo 2"];

export default async function ModelRoutesPage() {
  const tenant = await requireTenant();
  const [routing, media] = await Promise.all([getModelRouting(tenant), getMediaModels(tenant)]);
  const manage = can(tenant, "settings:manage");

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Modelos de IA" description="Qué modelo usa cada tipo de tarea y cuál lo sustituye si falla. Los textos de cada tarea se envían al proveedor que elijas." />
      <div className="mb-4">
        <Notice tone="blue" title="Cada modelo de pago necesita su clave y su tarifa">
          La clave se define en .env y la tarifa en <Link href="/admin/precios" className="underline">Tarifas de IA</Link>. Un tipo de tarea sin rutas usa el proveedor global de .env.
        </Notice>
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          {routing.map((r) => (
            <Card key={r.taskClass} title={label("aiTaskClass", r.taskClass)} description={HELP[r.taskClass]}>
              {r.problem ? <div className="mb-3"><Notice tone="red" title="Ningún modelo listo">{r.problem} Los agentes de este tipo no se ejecutarán.</Notice></div> : null}
              {r.routes.length === 0 ? (
                <p className="text-sm text-slate-700">Usa el proveedor global: <strong className="font-medium text-slate-900">{!r.active ? "sin tarifa" : r.active.provider === "mock" ? "Simulado" : `${r.active.provider} / ${r.active.model}`}</strong></p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-xl text-sm ring-1 ring-slate-200">
                  {r.routes.map((route) => (
                    <li key={route.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs/5 text-slate-500">{ORDER[route.priority] ?? `Respaldo ${route.priority}`} · {route.provider}</p>
                        <code className="font-mono text-[13px] break-all text-slate-900">{route.model}</code>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge dot tone={route.blocked ? "yellow" : "green"}>{route.blocked ?? "Lista"}</Badge>
                        {manage ? (
                          <ActionForm action={deleteModelRouteAction.bind(null, route.id)} confirmMessage="¿Quitar esta ruta? Si no queda ninguna, este tipo de tarea usará el proveedor global.">
                            <SubmitButton variant="ghost" size="sm" destructive>Quitar</SubmitButton>
                          </ActionForm>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
          <Card title="Imágenes y video" description="Con Replicate. Cada archivo lo confirmas tú viendo su precio.">
            {media.IMAGE.simulated ? <div className="mb-3"><Notice tone="yellow">Falta REPLICATE_API_TOKEN en .env: las imágenes y los videos se simulan, sin archivo ni coste.</Notice></div> : null}
            <ul className="divide-y divide-slate-100 rounded-xl text-sm ring-1 ring-slate-200">
              {[media.IMAGE, media.VIDEO].map((m) => (
                <li key={m.taskClass} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0"><p className="text-xs/5 text-slate-500">{label("aiTaskClass", m.taskClass)}</p><code className="font-mono text-[13px] break-all text-slate-900">{m.model ?? "sin modelo"}</code></div>
                  <Badge dot tone={m.model && m.priceUsd ? "green" : "gray"}>{m.priceUsd ? `${m.priceUsd} USD por archivo` : "Precio desconocido"}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        {manage ? (
          <div className="flex flex-col gap-6">
          <Card icon={Route} title="Asignar modelo" description="Si ya hay uno en ese orden, se sustituye.">
            <ActionForm action={saveModelRouteAction} className="flex flex-col gap-3">
              <SelectField name="taskClass" label="Tipo de tarea" options={routing.map((r) => ({ value: r.taskClass, label: label("aiTaskClass", r.taskClass) }))} />
              <SelectField name="priority" label="Orden" options={ORDER.map((o, i) => ({ value: String(i), label: o }))} />
              <SelectField name="provider" label="Proveedor" options={routeProviders.map((p) => ({ value: p, label: p }))} />
              <TextField name="model" label="Modelo" maxLength={100} hint="Identificador exacto que usa la API." required />
              <div className="flex justify-end"><SubmitButton>Guardar ruta</SubmitButton></div>
            </ActionForm>
          </Card>
          <Card title="Modelo de imagen o video" description="Copia el nombre y el precio de la página del modelo en Replicate.">
            <ActionForm action={saveMediaModelAction} className="flex flex-col gap-3">
              <SelectField name="taskClass" label="Para" options={[{ value: "IMAGE", label: "Imágenes" }, { value: "VIDEO", label: "Video" }]} />
              <TextField name="model" label="Modelo" maxLength={120} placeholder="black-forest-labs/flux-schnell" required />
              <TextField name="pricePerUnit" label="Precio por archivo (USD)" inputMode="decimal" hint="Por imagen, o por video completo." required />
              <TextField name="verifiedAt" type="date" label="Comprobado el" required />
              <TextField name="sourceUrl" type="url" label="Página del precio" placeholder="https://replicate.com/pricing" />
              <div className="flex justify-end"><SubmitButton>Guardar modelo</SubmitButton></div>
            </ActionForm>
          </Card>
          </div>
        ) : null}
      </div>
    </>
  );
}
