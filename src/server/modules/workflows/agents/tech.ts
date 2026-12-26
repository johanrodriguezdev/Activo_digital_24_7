import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { funnelReadiness } from "@/server/modules/funnels/service";
import type { TenantContext } from "@/server/permissions";
import { defineStepAgent } from "../types";
import { buildOutputSchema } from "./build";

const checkSchema = z.object({ key: z.string(), label: z.string(), status: z.enum(["OK", "NEEDED", "MANUAL"]), detail: z.string() });
export const techOutputSchema = z.object({ checks: z.array(checkSchema), needsCheckout: z.boolean(), needsPrivacy: z.boolean(), problems: z.array(z.string()) });
export type TechOutput = z.infer<typeof techOutputSchema>;

const isComplement = (kind: string) => kind === "UPSELL" || kind === "DOWNSELL";

/** Estado real de lo que hace falta para publicar. Se calcula con las mismas reglas que la publicación. */
export async function launchReadiness(ctx: TenantContext, funnelId: string): Promise<TechOutput> {
  const [{ pages }, webhooks] = await Promise.all([
    funnelReadiness(ctx, funnelId),
    db.integration.count({ where: { organizationId: ctx.organizationId, kind: { in: ["PAYMENTS", "ADS", "ANALYTICS"] }, status: "CONFIGURED" } }),
  ]);
  // Las páginas de upsell y downsell dependen de su propia aprobación y no frenan el lanzamiento.
  const all = pages.filter((p) => !isComplement(p.kind)).flatMap((p) => p.problems.map((problem) => ({ title: p.title, problem })));
  const checkout = all.filter((p) => p.problem.includes("(CTA)"));
  const privacy = all.filter((p) => p.problem.includes("política de privacidad"));
  const rest = all.filter((p) => !checkout.includes(p) && !privacy.includes(p));
  const upsells = pages.filter((p) => isComplement(p.kind) && p.status === "DRAFT" && p.problems.length > 0);
  return {
    needsCheckout: checkout.length > 0,
    needsPrivacy: privacy.length > 0,
    problems: rest.map((p) => `${p.title}: ${p.problem}`),
    checks: [
      { key: "content", label: "Textos y oferta", status: rest.length ? "NEEDED" : "OK", detail: rest.length ? `${rest.length} puntos por resolver antes de publicar.` : "Cumplen las reglas de publicación." },
      { key: "checkout", label: "Enlace de pago", status: checkout.length ? "NEEDED" : "OK", detail: checkout.length ? "Pega tu enlace de pago o de pedido por WhatsApp." : "Los botones de compra tienen enlace." },
      { key: "privacy", label: "Política de privacidad", status: privacy.length ? "NEEDED" : "OK", detail: privacy.length ? "El formulario de contacto la exige." : "No falta nada." },
      ...(upsells.length ? [{ key: "upsell", label: "Ofertas adicionales", status: "MANUAL" as const, detail: "El upsell y el downsell se publican aparte, cuando apruebes su precio." }] : []),
      { key: "tracking", label: "Píxel de Meta y pagos automáticos", status: webhooks ? "OK" : "MANUAL", detail: webhooks ? "Hay una integración activa." : "La app todavía no los conecta: registra los pedidos a mano o impórtalos." },
    ],
  };
}

/** TechAgent: comprueba conexiones y requisitos. No cambia ninguna configuración. */
export const techAgent = defineStepAgent({
  key: "tech",
  name: "Técnico",
  task: "Pagos, privacidad, píxel y conexiones",
  inputSchema: z.object({ build: buildOutputSchema }),
  outputSchema: techOutputSchema,
  buildInput: ({ outputs }) => ({ build: outputs.build }),
  async run({ ctx, say }, { build }) {
    await say("Comprobando qué falta para publicar…");
    const output = await launchReadiness(ctx, build.funnelId);
    const missing = output.checks.filter((c) => c.status === "NEEDED").map((c) => c.label.toLowerCase());
    return { status: "COMPLETED", output, simulated: false, summary: missing.length ? `Falta: ${missing.join(", ")}.` : "Todo listo para publicar." };
  },
});
