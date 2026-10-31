import clsx from "clsx";
import { Images, Info, Pencil, Star, Trash2, TriangleAlert } from "lucide-react";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { Thumbnail } from "@/components/media";
import { buttonClass, Card, EmptyState, ExternalLink, ICON_STROKE } from "@/components/ui";
import { formatBytes } from "@/lib/format";
import { isExternalAsset, MAX_IMAGES_PER_PRODUCT, productImageSrc } from "@/lib/product-images";
import type { ProductOverview } from "@/server/modules/products/service";
import { addProductImageUrlAction, deleteProductImageAction, setPrimaryImageAction, updateImageAltAction } from "../../actions";
import { ImageUpload } from "../image-upload";

type Asset = ProductOverview["product"]["assets"][number];

const MIME_LABEL: Record<string, string> = { "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP" };

export function ImagesTab({ overview, canWrite }: { overview: ProductOverview; canWrite: boolean }) {
  const { product } = overview;
  const assets = product.assets;
  const withAlt = assets.filter((a) => a.altText?.trim()).length;
  return (
    <Card
      title="Imágenes"
      icon={Images}
      description="Hasta 10. La principal aparece en el listado y en la cabecera."
      actions={<span className="text-xs/5 text-slate-500 tabular-nums">{assets.length} de {MAX_IMAGES_PER_PRODUCT}</span>}
    >
      {assets.length > 0 ? <AltCoverage total={assets.length} withAlt={withAlt} /> : null}
      {assets.length === 0 ? (
        <EmptyState
          bare
          icon={Images}
          title={canWrite ? "Este producto aún no tiene imágenes" : "Este producto aún no tiene imágenes."}
          description={canWrite ? "Sube una foto o pega la URL de la imagen del proveedor." : undefined}
        />
      ) : (
        <ul className="grid grid-flow-dense grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-label="Imágenes del producto">
          {assets.map((asset, index) => (
            <GalleryItem key={asset.id} asset={asset} primary={index === 0} productId={product.id} canWrite={canWrite} />
          ))}
        </ul>
      )}
      {canWrite ? (
        <div className="mt-5 border-t border-slate-200/80 pt-5">
          {assets.length >= MAX_IMAGES_PER_PRODUCT ? (
            <p className="text-xs/5 text-slate-500">Has llegado al máximo de {MAX_IMAGES_PER_PRODUCT} imágenes. Elimina una para añadir otra.</p>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <ImageUpload productId={product.id} />
              <div className="lg:border-l lg:border-slate-200/80 lg:pl-6">
                <div className="mb-4 flex items-center gap-3 text-xs text-slate-500 lg:hidden" aria-hidden>
                  <span className="h-px flex-1 bg-slate-200" />o<span className="h-px flex-1 bg-slate-200" />
                </div>
                <h3 className="mb-3 text-sm/5 font-semibold text-slate-900">O pega la URL de una imagen</h3>
                <ActionForm action={addProductImageUrlAction} className="flex flex-col gap-4">
                  <input type="hidden" name="productId" value={product.id} />
                  <TextField
                    type="url"
                    name="url"
                    label="URL de la imagen"
                    placeholder="https://…"
                    inputMode="url"
                    required
                    maxLength={2000}
                    hint="Solo https. La imagen se carga desde su sitio de origen: si allí la cambian o la borran, dejará de verse."
                  />
                  <TextField name="altText" label="Texto alternativo (opcional)" maxLength={200} />
                  <div className="flex justify-end">
                    <SubmitButton variant="secondary" pendingText="Añadiendo…">Añadir por URL</SubmitButton>
                  </div>
                </ActionForm>
              </div>
            </div>
          )}
          <p className="mt-5 flex gap-1.5 text-xs/5 text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
            Las imágenes se guardan tal cual, incluidos sus metadatos (por ejemplo, la ubicación de una foto hecha con el móvil).
          </p>
        </div>
      ) : null}
    </Card>
  );
}

/** Cuántas imágenes tienen texto alternativo: lo leen buscadores y lectores de pantalla, y las páginas de venta lo usan. */
function AltCoverage({ total, withAlt }: { total: number; withAlt: number }) {
  const complete = withAlt === total;
  return (
    <div className="mb-5 flex flex-col gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <p className="text-[13px]/5 text-slate-700 sm:flex-1">
        <span className="font-medium text-slate-900 tabular-nums">{withAlt} de {total}</span> con texto alternativo.{" "}
        <span className="text-slate-500">
          {complete ? "Todas describen lo que se ve." : "Descríbelas en una frase: lo leen los buscadores y los lectores de pantalla."}
        </span>
      </p>
      <span className="flex items-center gap-0.5 sm:w-48" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={clsx("h-1.5 flex-1 rounded-full", i < withAlt ? "bg-brand-500" : "bg-amber-300")} />
        ))}
      </span>
    </div>
  );
}

/** Tarjeta de la galería (diseño §4.12). La principal ocupa el doble. */
function GalleryItem({ asset, primary, productId, canWrite }: { asset: Asset; primary: boolean; productId: string; canWrite: boolean }) {
  const external = isExternalAsset(asset);
  const alt = asset.altText?.trim() || null;
  return (
    <li className={clsx("group/img flex flex-col overflow-hidden rounded-lg border bg-white", primary ? "col-span-2 row-span-2 border-brand-300 shadow-[0_8px_24px_rgb(0_55_112/0.10)]" : "border-line")}>
      <div className={clsx("relative aspect-square border-b border-slate-200/80", primary && "sm:aspect-auto sm:min-h-64 sm:flex-1")}>
        <Thumbnail src={productImageSrc(asset)} alt={asset.altText ?? ""} size="fill" />
        {primary ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-white/95 px-2 py-0.5 text-xs font-medium text-slate-900 shadow-xs ring-1 ring-slate-200">
            <Star className="h-3 w-3 fill-brand-600 text-brand-600" strokeWidth={ICON_STROKE} aria-hidden />
            Principal
          </span>
        ) : null}
        {canWrite ? (
          <div className="absolute top-2 right-2 flex gap-1">
            {primary ? null : (
              <ActionForm action={setPrimaryImageAction.bind(null, asset.id, productId)}>
                <button type="submit" className={clsx(buttonClass("secondary", "w-10 px-0 shadow-xs sm:w-8", "sm"))} aria-label="Hacer principal" title="Hacer principal">
                  <Star className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
                </button>
              </ActionForm>
            )}
            <ActionForm
              action={deleteProductImageAction.bind(null, asset.id)}
              confirmMessage="Se eliminará esta imagen del producto. Si es una imagen subida, también se borrará el archivo."
              confirmLabel="Eliminar imagen"
            >
              <button
                type="submit"
                className={buttonClass("secondary", "w-10 px-0 text-red-700 shadow-xs hover:bg-red-50 hover:text-red-800 sm:w-8", "sm")}
                aria-label="Eliminar imagen"
                title="Eliminar imagen"
              >
                <Trash2 className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
              </button>
            </ActionForm>
          </div>
        ) : null}
      </div>
      <div className={clsx("flex flex-col gap-1.5 p-2.5", !primary && "flex-1")}>
        <p className="truncate text-xs/5 text-slate-500">
          {external && asset.externalUrl ? (
            <ExternalLink href={asset.externalUrl} />
          ) : (
            <span title={asset.fileName}>{MIME_LABEL[asset.mimeType] ?? "Imagen"} · {formatBytes(asset.sizeBytes)}</span>
          )}
        </p>
        {canWrite ? (
          <details className="group/alt">
            <summary
              className={clsx(
                "-mx-1 flex cursor-pointer list-none items-start gap-1.5 rounded-md px-1 py-0.5 text-xs/5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden",
                alt ? "text-slate-700" : "font-medium text-amber-800",
              )}
            >
              {alt ? (
                <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={ICON_STROKE} aria-hidden />
              ) : (
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
              )}
              <span className="line-clamp-2">{alt ?? "Añadir texto alternativo"}</span>
              {alt ? <span className="sr-only">(editar texto alternativo)</span> : null}
            </summary>
            <ActionForm action={updateImageAltAction.bind(null, asset.id, productId)} className="mt-2 flex flex-col gap-2">
              <TextField name="altText" label="Texto alternativo" maxLength={200} defaultValue={asset.altText} placeholder="Ej.: lámpara encendida sobre una mesa de noche" />
              <SubmitButton size="sm">Guardar</SubmitButton>
            </ActionForm>
          </details>
        ) : (
          <p className={clsx("line-clamp-2 text-xs/5", alt ? "text-slate-700" : "text-amber-800")}>{alt ?? "Sin texto alternativo"}</p>
        )}
      </div>
    </li>
  );
}
