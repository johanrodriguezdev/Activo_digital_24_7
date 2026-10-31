// Utilidades puras de imágenes de producto, válidas en servidor y cliente (sin acceso a datos).

/** Tamaño máximo de una imagen subida (5 MB). El servidor lo vuelve a comprobar con los bytes reales. */
export const MAX_IMAGE_BYTES = 5_242_880;
export const MAX_IMAGES_PER_PRODUCT = 10;
/** Tipos admitidos en la subida. SVG y GIF quedan fuera a propósito (ver SECURITY_MODEL.md). */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

type AssetRef = { id: string; externalUrl: string | null };

/** Única regla que distingue una imagen por URL externa de un archivo subido (S-2). */
export function isExternalAsset(asset: { externalUrl: string | null }): boolean {
  return asset.externalUrl !== null;
}

/** Dirección para pintar la imagen: la URL externa tal cual o la ruta protegida del archivo subido. */
export function productImageSrc(asset: AssetRef | null | undefined): string | null {
  if (!asset) return null;
  return isExternalAsset(asset) ? asset.externalUrl : `/api/archivos/${encodeURIComponent(asset.id)}`;
}
