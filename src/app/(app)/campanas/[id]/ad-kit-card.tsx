import { Info, Megaphone } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, DescriptionList, ICON_STROKE, SimulatedBadge } from "@/components/ui";
import { label } from "@/lib/labels";
import { adCopyText, adRatioFor, type AdKitRead, type AdRatio } from "@/server/modules/campaigns/ad-kit";
import { SuggestedImage } from "../../paginas/[id]/suggested-image";

const RATIO_USE: Record<AdRatio, string> = { "4:5": "4:5 · feed", "9:16": "9:16 · historias y Reels" };

/**
 * «Anuncio gancho» de una campaña creada por el flujo: 3 hooks para probar en A/B con el mismo formato,
 * texto principal, titular y CTA, y un prompt de imagen por hook. Componente de servidor de solo lectura:
 * es un borrador para copiar, la aplicación no publica anuncios. Sin anuncio gancho no se muestra.
 */
export function AdKitCard({ read, campaignId }: { read: AdKitRead; campaignId: string }) {
  if (read.status === "none") return null;
  if (read.status === "invalid") {
    return (
      <Card icon={Megaphone} title="Anuncio gancho">
        <p className="text-sm/6 text-slate-600">Anuncio gancho no disponible: el borrador guardado no tiene el formato esperado. Las variantes de la campaña no se ven afectadas.</p>
      </Card>
    );
  }
  const { kit } = read;
  const ratio = adRatioFor(kit.format);
  const video = kit.format === "SHORT_VIDEO";
  return (
    <Card
      icon={Megaphone}
      title="Anuncio gancho"
      description="3 hooks para probar en A/B. El resto del anuncio es igual en los 3."
      actions={<><SimulatedBadge simulated={kit.simulated} /><Badge tone="gray">{label("adFormat", kit.format)}</Badge></>}
    >
      <div className="flex flex-col gap-5">
        {/* Aviso fijo: sin role (no es un cambio de estado) y neutro, para no repetir el Notice azul de la página. */}
        <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700">
          <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={ICON_STROKE} />
          Borrador: la aplicación no publica anuncios. Cópialo en tu plataforma de anuncios.
        </p>
        <DescriptionList
          items={[
            { term: "Formato", value: label("adFormat", kit.format) },
            { term: "Proporción", value: RATIO_USE[ratio] },
            { term: "Texto principal", value: kit.primaryText || "—", wide: true },
            { term: "Titular", value: kit.headline || "—" },
            { term: "Llamada a la acción", value: kit.callToAction || "—" },
          ]}
        />
        <div>
          <h3 className="text-sm/5 font-semibold text-slate-900">Variaciones</h3>
          <p className="mt-0.5 text-[13px]/5 text-slate-600">«Copiar texto» copia el hook, el texto principal, el titular y la llamada a la acción, en ese orden.</p>
          <ol className="mt-3 flex flex-col gap-4">
            {kit.hooks.map((h, i) => {
              const copyText = (className?: string) => (
                <CopyButton text={adCopyText(kit, h)} label="Copiar texto" copiedMessage={`Texto de la variación ${i + 1} copiado al portapapeles`} className={className} />
              );
              return (
                <li key={h.angle} aria-labelledby={`hook-${campaignId}-${i}`} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 id={`hook-${campaignId}-${i}`} className="flex flex-wrap items-center gap-2 text-sm/5 font-semibold text-slate-900">
                      Variación {i + 1} <Badge tone="blue">{label("adHookAngle", h.angle)}</Badge>
                    </h4>
                    <span className="max-sm:hidden">{copyText()}</span>
                  </div>
                  <p className="text-[15px]/6 font-medium text-balance whitespace-pre-wrap text-slate-900">{h.hook || "—"}</p>
                  <div className="sm:hidden">{copyText("w-full")}</div>
                  {video ? (
                    <div>
                      <p id={`video-${campaignId}-${i}`} className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Primeros 3 segundos</p>
                      <p aria-labelledby={`video-${campaignId}-${i}`} className="mt-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm/6 whitespace-pre-wrap text-slate-800">
                        {h.videoOpening || "—"}
                      </p>
                    </div>
                  ) : null}
                  <SuggestedImage
                    sectionId={`${campaignId}-hook-${i}`}
                    brief={null}
                    prompt={h.imagePrompt || null}
                    stale={false}
                    title={`Imagen sugerida · ${h.imageRatio}`}
                    note="Úsalo en Midjourney, Ideogram o DALL·E. Sin texto en la imagen: el texto va en el anuncio."
                    copiedMessage={`Prompt de la variación ${i + 1} copiado al portapapeles`}
                  />
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </Card>
  );
}
