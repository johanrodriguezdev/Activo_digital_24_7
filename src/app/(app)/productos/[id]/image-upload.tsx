"use client";

import { FetchForm, FileField, SubmitButton, TextField } from "@/components/form";
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES } from "@/lib/product-images";

/** Subida de una imagen al Route Handler `/api/productos/[id]/imagenes` (arquitectura §1.2, diseño §4.10). */
export function ImageUpload({ productId, workflowId }: { productId: string; workflowId?: string }) {
  return (
    <FetchForm
      endpoint={`/api/productos/${encodeURIComponent(productId)}/imagenes`}
      className="flex flex-col gap-4"
      pendingMessage="Subiendo la imagen…"
      networkErrorMessage="No se pudo subir la imagen. Revisa la conexión e inténtalo de nuevo."
      statusMessages={{
        401: "Tu sesión ha caducado. Vuelve a iniciar sesión.",
        403: "Tu rol no permite subir imágenes.",
        413: "La imagen supera el máximo de 5 MB.",
        429: "Has subido muchas imágenes en poco tiempo. Inténtalo más tarde.",
      }}
    >
      {/* Desde un lanzamiento, la foto se coloca también en sus páginas en borrador. */}
      {workflowId ? <input type="hidden" name="workflowId" value={workflowId} /> : null}
      <FileField
        name="file"
        label="Subir archivo"
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        maxBytes={MAX_IMAGE_BYTES}
        required
        prompt="Elige una imagen"
        hint="JPG, PNG o WebP · máximo 5 MB"
        typeError="Formato no admitido. Usa JPG, PNG o WebP (SVG y GIF no se admiten)."
      />
      <TextField name="altText" label="Texto alternativo (opcional)" maxLength={200} hint="Describe la imagen para quien no puede verla." />
      <noscript>
        <p className="text-xs text-slate-500">La subida de archivos necesita JavaScript. Puedes añadir la imagen por URL.</p>
      </noscript>
      <div className="flex justify-end">
        <SubmitButton pendingText="Subiendo…">Subir imagen</SubmitButton>
      </div>
    </FetchForm>
  );
}
