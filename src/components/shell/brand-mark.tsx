import clsx from "clsx";

/**
 * Marca de AI Revenue OS: tres peldaños que suben, la ruta del producto a la venta.
 * Cuadro con degradado índigo → rubí y peldaños blancos; `size` fija el lado en píxeles.
 */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <span
      className={clsx("flex shrink-0 items-center justify-center rounded-lg bg-linear-135 from-brand-600 via-brand-500 to-acento-500 text-white shadow-[0_1px_3px_rgb(46_43_140/0.35)]", className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 16 16" width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} fill="currentColor">
        <rect x="1.5" y="9.5" width="3.5" height="5" rx="1" />
        <rect x="6.25" y="5.75" width="3.5" height="8.75" rx="1" />
        <rect x="11" y="1.5" width="3.5" height="13" rx="1" />
      </svg>
    </span>
  );
}
