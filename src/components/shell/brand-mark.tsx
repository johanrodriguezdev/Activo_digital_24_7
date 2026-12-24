import clsx from "clsx";

/**
 * Marca de AI Revenue OS: un activo digital que vende 24/7. El anillo abierto es el ciclo continuo
 * (siempre encendido) y la flecha de tendencia que sale por su hueco son los ingresos que crecen.
 * Cuadro azul cobalto (`brand-600`) con trazos claros, igual en ambos temas. `size` fija el lado en píxeles.
 */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <span
      className={clsx("flex shrink-0 items-center justify-center rounded-lg bg-brand-600 text-on-accent ring-1 ring-on-accent/10", className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg
        viewBox="0 0 16 16"
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Ciclo 24/7: anillo con un hueco arriba a la derecha. */}
        <path d="M13.25 8 A5.25 5.25 0 1 1 8.91 2.83" strokeWidth="1.6" opacity="0.6" />
        {/* Tendencia al alza que atraviesa el hueco del anillo. */}
        <path d="M4.5 10.5 L7 8 L8.75 9.75 L14.5 4" strokeWidth="1.7" />
        <path d="M11.75 4 H14.5 V6.75" strokeWidth="1.7" />
      </svg>
    </span>
  );
}
