import "server-only";
import { db } from "@/server/db";
import type { TenantContext } from "@/server/permissions";

/** Un paso de la ruta hasta vender. `here`: se resuelve en la misma pantalla. */
export interface SellingStep { key: string; title: string; done: boolean; detail: string; href?: string; linkLabel?: string; newTab?: boolean }

interface PathInput {
  productId: string | null;
  needsPhoto: boolean;
  estimates: number;
  questions: number;
  published: { id: string; path: string } | null;
  cashOnDelivery: boolean;
  campaignId: string | null;
  baseUrl: string;
}

const isLocal = (url: string) => /^https?:\/\/(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(url);

/**
 * Qué falta para vender de verdad, en orden. Se calcula con datos registrados; lo que la aplicación no puede
 * comprobar (que los anuncios estén activos en Meta) se dice tal cual en lugar de darlo por hecho.
 */
export async function sellingPath(ctx: TenantContext, input: PathInput): Promise<SellingStep[]> {
  const items = { some: { productId: input.productId ?? "" } };
  const where = { organizationId: ctx.organizationId, items };
  const [tests, real, campaign] = await Promise.all([
    db.order.count({ where: { ...where, dataOrigin: "TEST" } }),
    db.order.count({ where: { ...where, dataOrigin: "REAL" } }),
    input.campaignId ? db.campaign.findFirst({ where: { id: input.campaignId, organizationId: ctx.organizationId }, select: { id: true, status: true } }) : null,
  ]);
  const local = isLocal(input.baseUrl);
  return [
    { key: "photo", title: "Foto del producto", done: !input.needsPhoto, detail: input.needsPhoto ? "Súbela arriba: la app la coloca en la página." : "Ya está en la página." },
    { key: "estimates", title: "Datos confirmados", done: input.estimates === 0, detail: !input.estimates ? "No queda ningún dato estimado." : input.published ? "La página se publicó con datos que la IA estimó: compruébalos." : "Revisa abajo lo que la IA estimó y confírmalo o corrígelo.", ...(input.estimates && input.published ? { href: `/paginas/${input.published.id}`, linkLabel: "Revisar página" } : {}) },
    { key: "facts", title: "Dudas de tus compradores", done: input.questions === 0, detail: input.questions && input.published ? "Quedaron preguntas sin responder. Añade esos datos a la página cuando los tengas." : input.questions ? `Responde abajo ${input.questions === 1 ? "la pregunta" : `las ${input.questions} preguntas`} del editor y los agentes mejoran la página.` : "La página responde lo principal." },
    { key: "publish", title: "Página publicada", done: Boolean(input.published), detail: input.published ? "Tu página está activa." : "Pulsa «Aprobar y publicar» cuando te guste el resultado." },
    ...(input.cashOnDelivery ? [{
      key: "test-order", title: "Pedido de prueba", done: tests > 0,
      detail: tests ? "El formulario funciona y el pedido llegó a la app." : input.published ? "Haz un pedido como si fueras el cliente. Queda marcado como prueba." : "Podrás hacerlo en cuanto publiques.",
      ...(input.published && !tests ? { href: `${input.published.path}?prueba=1#pedido`, linkLabel: "Hacer pedido de prueba", newTab: true } : {}),
    }] : []),
    { key: "domain", title: "Página visible en internet", done: !local, detail: local ? "Hoy la app solo se abre en este computador: tus clientes no pueden entrar. Hay que instalarla en un servidor con tu dominio antes de pagar anuncios." : `Tus clientes entran en ${input.baseUrl}.` },
    {
      key: "ads", title: "Anuncios en marcha", done: campaign?.status === "ACTIVE",
      detail: campaign?.status === "ACTIVE" ? "La campaña está marcada como activa en la app." : "Los textos están listos abajo. Créala en Meta con tu presupuesto y márcala aquí como activa.",
      ...(campaign ? { href: `/campanas/${campaign.id}`, linkLabel: "Abrir campaña" } : {}),
    },
    { key: "first-order", title: "Primer pedido real", done: real > 0, detail: real ? "Confirma cada pedido por teléfono o WhatsApp antes de despachar." : "Cuando llegue, la app te crea la tarea de confirmarlo.", ...(real ? { href: "/pedidos", linkLabel: "Ver pedidos" } : {}) },
  ];
}
