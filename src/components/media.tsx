"use client";

import { useState } from "react";
import clsx from "clsx";
import { ImageOff, Package } from "lucide-react";
import { ICON_STROKE } from "./ui";

export type ThumbnailSize = "sm" | "md" | "lg" | "fill";

const BOX: Record<ThumbnailSize, string> = {
  sm: "h-10 w-10 rounded-md",
  md: "h-16 w-16 rounded-lg",
  lg: "h-11 w-11 rounded-lg sm:h-14 sm:w-14",
  fill: "h-full w-full",
};

const ICON: Record<ThumbnailSize, string> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-5 w-5",
  fill: "h-8 w-8",
};

/**
 * Marcador cuando no hay imagen (`Package`) o cuando no se pudo cargar (`ImageOff`). Nunca se
 * inventa una imagen de relleno.
 */
export function ImagePlaceholder({ size = "md", broken = false, className }: { size?: ThumbnailSize; broken?: boolean; className?: string }) {
  const Icon = broken ? ImageOff : Package;
  return (
    <span
      title={broken ? "No se pudo cargar la imagen" : undefined}
      className={clsx(
        "flex shrink-0 flex-col items-center justify-center gap-1 bg-slate-50 text-slate-300 ring-1 ring-slate-200/80 ring-inset",
        BOX[size],
        className,
      )}
    >
      <Icon aria-hidden className={ICON[size]} strokeWidth={ICON_STROKE} />
      {size === "fill" ? (
        <span className="text-xs/5 text-slate-500">{broken ? "Imagen no disponible" : "Sin imagen"}</span>
      ) : (
        <span className="sr-only">{broken ? "Imagen no disponible" : "Sin imagen"}</span>
      )}
    </span>
  );
}

/**
 * Miniatura de una imagen de producto (subida o por URL externa). Usa `<img>` y no `next/image`
 * para que el servidor nunca descargue URLs externas; `no-referrer` evita revelar la página de
 * origen al sitio del proveedor.
 */
export function Thumbnail({ src, alt, size = "md", className }: { src: string | null; alt: string; size?: ThumbnailSize; className?: string }) {
  // Se recuerda qué dirección falló: si cambia `src`, se vuelve a intentar sin efectos.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return <ImagePlaceholder size={size} broken={Boolean(src)} className={className} />;
  return (
    <span className={clsx("relative block shrink-0 overflow-hidden bg-slate-100 ring-1 ring-slate-200/80 ring-inset", BOX[size], className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- regla de rendimiento: next/image descargaría en el servidor las URLs externas del proveedor (ver 02-arquitectura §1.3). */}
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
        onError={() => setFailedSrc(src)}
      />
    </span>
  );
}
