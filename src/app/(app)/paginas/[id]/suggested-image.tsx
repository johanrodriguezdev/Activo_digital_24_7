import { ImageIcon } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { ICON_STROKE } from "@/components/ui";

/**
 * «Imagen sugerida» de una sección (editor): qué imagen usar y el prompt en inglés para Midjourney, Ideogram
 * o DALL·E, de solo lectura. Componente de servidor: al cliente solo llega el texto del prompt (CopyButton).
 * Es material de trabajo: nunca se muestra en la página pública. Sin brief ni prompt no se muestra.
 * `title`, `note` y `copiedMessage` permiten reutilizarlo fuera del editor (anuncio gancho); sin ellos, la
 * salida es la de siempre.
 */
export function SuggestedImage({ sectionId, brief, prompt, stale, title = "Imagen sugerida", note, copiedMessage = "Prompt copiado al portapapeles" }: {
  sectionId: string;
  brief: string | null;
  prompt: string | null;
  stale: boolean;
  title?: string;
  /** Nota final propia; por defecto, la del editor de páginas. */
  note?: string;
  copiedMessage?: string;
}) {
  if (!brief && !prompt) return null;
  const copy = (className?: string) => prompt ? <CopyButton text={prompt} label="Copiar prompt" copiedMessage={copiedMessage} className={className} /> : null;
  return (
    <section aria-labelledby={`img-${sectionId}`} className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`img-${sectionId}`} className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <ImageIcon aria-hidden className="h-4 w-4 text-slate-500" strokeWidth={ICON_STROKE} /> {title}
        </h3>
        {prompt ? <span className="hidden sm:block">{copy()}</span> : null}
      </div>
      {brief ? <p className="text-sm/6 text-slate-700">{brief}</p> : null}
      {prompt ? (
        <>
          <p id={`prompt-${sectionId}`} className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Prompt en inglés</p>
          <pre
            lang="en"
            tabIndex={0}
            aria-labelledby={`prompt-${sectionId}`}
            className="max-h-40 overflow-auto rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs/5 break-words whitespace-pre-wrap text-slate-800 select-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            {prompt}
          </pre>
          <div className="sm:hidden">{copy("w-full")}</div>
        </>
      ) : null}
      <p className="text-xs/5 text-slate-600">{note ?? `Material de trabajo: no se muestra en la página pública.${prompt ? " Úsalo en Midjourney, Ideogram o DALL·E." : ""}`}</p>
      {stale ? <p className="text-xs/5 text-slate-600">Se generó con el texto de la IA. Si cambias mucho la sección, revisa que la imagen siga encajando.</p> : null}
    </section>
  );
}
