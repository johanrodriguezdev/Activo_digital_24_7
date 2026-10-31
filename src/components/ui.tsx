import Link from "next/link";
import clsx from "clsx";
import {
  Check,
  ChevronLeft,
  Circle,
  CircleAlert,
  CircleCheck,
  Dot,
  ExternalLink as ExternalLinkIcon,
  Hourglass,
  Info,
  LoaderCircle,
  type LucideIcon,
  Minus,
  TriangleAlert,
  X,
} from "lucide-react";
import { createElement } from "react";
import type { ComponentProps, ReactNode } from "react";
import { NAVIGATION } from "@/components/shell/nav";

export { clsx as cx };

/** Grosor de trazo de los iconos del contenido: el mismo que usa el menú lateral. */
export const ICON_STROKE = 1.75;

// Los estilos de botón y de los controles viven en globals.css (.btn, .field-control) para
// compartirlos también con los formularios de filtros que no usan estos componentes.
const buttonVariants = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  danger: "btn-danger",
  ghost: "btn-ghost",
} as const;
export type ButtonVariant = keyof typeof buttonVariants;
/** `sm`: acciones de tabla y de cabecera de tarjeta (32 px en escritorio, 40 px en móvil). */
export type ButtonSize = "md" | "sm";

export function buttonClass(variant: ButtonVariant = "primary", className?: string, size: ButtonSize = "md") {
  return clsx("btn", buttonVariants[variant], size === "sm" && "btn-sm", className);
}

export function Button({ variant = "primary", size, className, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button className={buttonClass(variant, className, size)} {...props} />;
}

export function LinkButton({
  variant = "primary",
  size,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link className={buttonClass(variant, className, size)} {...props} />;
}

export function PageHeader({
  title,
  description,
  actions,
  icon: Icon,
  back,
  meta,
  tabs,
  media,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Icono de la sección (el mismo del menú lateral). */
  icon?: LucideIcon;
  /** Enlace de vuelta al listado, sobre el título. */
  back?: { href: string; label: string };
  /** Insignias o datos breves en una línea propia bajo el título. */
  meta?: ReactNode;
  /** Navegación de pestañas a todo el ancho, al pie de la cabecera (normalmente <TabNav />). */
  tabs?: ReactNode;
  /** Imagen (p. ej. la principal del producto) en lugar del icono de sección. */
  media?: ReactNode;
}) {
  // Fichas y altas heredan el icono de su sección (el del menú lateral) a partir del enlace de vuelta.
  const HeaderIcon = Icon ?? (back ? sectionIcon(back.href) : undefined);
  return (
    <div className="mb-6">
      {/* «Volver»: py-2 amplía el objetivo táctil; -mt-2 lo compensa (8 px + mb-1 = 12 px bajo el enlace). */}
      {back ? (
        <Link
          href={back.href}
          className="group -mt-2 mb-1 inline-flex items-center gap-1 rounded-md py-2 text-[13px]/5 font-medium text-slate-500 transition-colors hover:text-slate-900"
        >
          <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" strokeWidth={ICON_STROKE} aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          {media ? (
            media
          ) : HeaderIcon ? (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-linear-135 from-brand-50 to-acento-100 text-brand-600 ring-1 ring-brand-100 sm:h-11 sm:w-11 sm:rounded-xl">
              {createElement(HeaderIcon, { className: "h-4.5 w-4.5 sm:h-5 sm:w-5", strokeWidth: ICON_STROKE, "aria-hidden": true })}
            </span>
          ) : null}
          {/* Con icono, el título se centra ópticamente con el icono de 44 px; con imagen (56 px), algo menos. */}
          <div className={clsx("min-w-0", media ? "sm:pt-1" : HeaderIcon && "sm:pt-1.5")}>
            <h1 className="text-[1.75rem]/9 font-light tracking-[-0.02em] text-balance text-slate-900 sm:text-[2rem]/10">{title}</h1>
            {meta ? <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]/5 text-slate-500">{meta}</div> : null}
            {description ? <p className="mt-1.5 max-w-3xl text-sm/6 text-pretty text-slate-600">{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2 sm:shrink-0 [&>*]:whitespace-nowrap">{actions}</div> : null}
      </div>
      {tabs ? <div className="mt-5">{tabs}</div> : null}
    </div>
  );
}

/** Icono del menú lateral para una ruta de listado (p. ej. «/ofertas»). */
function sectionIcon(href: string): LucideIcon | undefined {
  for (const group of NAVIGATION) for (const item of group.items) if (item.href === href) return item.icon;
  return undefined;
}

/**
 * Navegación de pestañas (enlaces). La activa lleva `aria-current="page"` y subrayado de marca.
 * En móvil queda en una sola línea con desplazamiento horizontal; `fade` añade un borde difuminado
 * que indica que hay más pestañas. `count` pinta un contador tras el texto.
 */
export function TabNav({ label, items, fade }: { label: string; items: { href: string; label: string; current: boolean; count?: number }[]; fade?: boolean }) {
  return (
    <nav
      aria-label={label}
      className={clsx(
        "-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden",
        fade && "max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]",
      )}
    >
      <ul className="flex min-w-max gap-5 border-b border-slate-200/80 sm:gap-6">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className="group relative -mb-px inline-flex h-10 items-center rounded-t-md text-[13px]/5 font-medium whitespace-nowrap text-slate-600 transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors hover:text-slate-900 hover:after:bg-slate-300 focus-visible:outline-offset-[-2px] aria-[current=page]:text-slate-900 aria-[current=page]:after:bg-brand-600"
            >
              {item.label}
              {item.count !== undefined ? (
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs/5 text-slate-600 tabular-nums group-aria-[current=page]:bg-brand-50 group-aria-[current=page]:text-brand-700">{item.count}</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Alternador de vista por enlaces (p. ej. Tabla / Cuadrícula). La opción activa lleva
 * `aria-current="page"` y se distingue por la forma (píldora blanca), no solo por el color.
 */
export function SegmentedNav({ label, items }: { label: string; items: { href: string; label: string; current: boolean; icon?: LucideIcon }[] }) {
  return (
    <nav aria-label={label} className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5 ring-1 ring-slate-200/80 ring-inset">
      {items.map(({ href, label: text, current, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={current ? "page" : undefined}
          className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px]/5 font-medium whitespace-nowrap text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-offset-0 sm:h-7 sm:px-2.5 aria-[current=page]:bg-white aria-[current=page]:text-slate-900 aria-[current=page]:shadow-xs aria-[current=page]:ring-1 aria-[current=page]:ring-slate-200"
        >
          {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden /> : null}
          {text}
        </Link>
      ))}
    </nav>
  );
}

/** Dominio de una URL http/https sin «www.», o null si no es una URL web válida. */
export function urlHost(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Enlace que sale de la app: nueva pestaña, `rel="noopener noreferrer nofollow"`, icono y aviso
 * para lectores de pantalla. Si el protocolo no es http/https, se muestra como texto plano.
 */
export function ExternalLink({
  href,
  children,
  className,
  iconOnly,
  label,
}: {
  href: string;
  /** Por defecto, el dominio. */
  children?: ReactNode;
  className?: string;
  /** Solo el icono (p. ej. en una tabla); `label` da su nombre accesible. */
  iconOnly?: boolean;
  label?: string;
}) {
  const host = urlHost(href);
  if (!host) return <span className="break-all text-slate-700">{children ?? href}</span>;
  if (iconOnly) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={href} aria-label={`${label ?? host} (se abre en otra pestaña)`} className={className}>
        <ExternalLinkIcon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={href}
      // Con className propio (p. ej. un botón), solo se conserva la disposición: el estilo de enlace chocaría con el del botón.
      className={clsx("inline-flex max-w-full items-center gap-1", !className && "rounded-sm font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline", className)}
    >
      <span className="truncate">{children ?? host}</span>
      <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} aria-hidden />
      <span className="sr-only"> (se abre en otra pestaña)</span>
    </a>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
  description,
  icon: Icon,
  stretch = false,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Texto bajo el título, en la cabecera. */
  description?: ReactNode;
  /** Icono lucide a la izquierda del título. */
  icon?: LucideIcon;
  /** true = ocupa la altura de su celda (iguala a la vecina). Por defecto la tarjeta no se estira. */
  stretch?: boolean;
}) {
  return (
    // Debe seguir siendo una <section>: la regla `section .filter-bar` depende de ello.
    <section className={clsx("surface", stretch ? "h-full" : "h-fit", className)}>
      {title || actions || Icon || description ? (
        <header className="flex flex-wrap items-center gap-x-3 gap-y-3 px-5 pt-4.5">
          {Icon ? (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
              <Icon className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            </span>
          ) : null}
          <div className="min-w-0 flex-1 basis-56">
            {title ? <h2 className="text-[15px]/6 font-medium tracking-[-0.01em] text-slate-900">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[13px]/5 text-pretty text-slate-500">{description}</p> : null}
          </div>
          {actions ? <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {/* El relleno p-5 es contrato con FormActions (-mx-5 -mb-5). */}
      <div className="p-5">{children}</div>
    </section>
  );
}

const tones = {
  gray: "bg-slate-100 text-slate-700 ring-slate-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  yellow: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  purple: "bg-violet-50 text-violet-700 ring-violet-200",
} as const;
export type Tone = keyof typeof tones;

const dotTones: Record<Tone, string> = {
  gray: "bg-slate-400",
  blue: "bg-blue-500",
  green: "bg-emerald-500",
  yellow: "bg-amber-500",
  red: "bg-red-500",
  purple: "bg-violet-500",
};

export function Badge({ tone = "gray", children, title, dot }: { tone?: Tone; children: ReactNode; title?: string; /** Punto de color del tono antes del texto (estados). */ dot?: boolean }) {
  return (
    <span title={title} className={clsx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", tones[tone], dot && "gap-1.5")}>
      {dot ? <span aria-hidden className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", dotTones[tone])} /> : null}
      {children}
    </span>
  );
}

const ORIGIN_TONE = { REAL: "green", TEST: "yellow", DEMO: "purple" } as const;
const ORIGIN_LABEL = { REAL: "Real", TEST: "Prueba", DEMO: "Demostración" } as const;

/** Marca obligatoria para distinguir datos reales de pruebas y demostraciones. */
export function OriginBadge({ origin }: { origin: "REAL" | "TEST" | "DEMO" }) {
  return <Badge tone={ORIGIN_TONE[origin]}>{ORIGIN_LABEL[origin]}</Badge>;
}

/** Aviso de stock con palabra («Sin stock», «Stock bajo»); nada si no hay alerta. */
export function StockBadge({ alert, title }: { alert: "LOW" | "OUT" | null; title?: string }) {
  if (alert === "OUT") return <Badge dot tone="red" title={title}>Sin stock</Badge>;
  if (alert === "LOW") return <Badge dot tone="yellow" title={title}>Stock bajo</Badge>;
  return null;
}

export function SimulatedBadge({ simulated }: { simulated: boolean }) {
  if (!simulated) return null;
  return (
    <Badge tone="purple" title="Generado por el proveedor de IA simulado. No es contenido de un modelo real ni evidencia comercial.">
      IA simulada
    </Badge>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon,
  bare = false,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
  /** Sin borde ni fondo propio: para usarlo dentro de una tarjeta. */
  bare?: boolean;
}) {
  return (
    <div className={clsx("relative overflow-hidden text-center", bare ? "px-4 py-8" : "surface px-6 py-14")}>
      {bare ? null : <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(60%_100%_at_50%_0%,var(--color-brand-100),transparent)] opacity-80" aria-hidden />}
      {Icon ? (
        <span className="relative mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-linear-135 from-brand-50 to-acento-100 text-brand-600 shadow-xs ring-1 ring-brand-100">
          <Icon className="h-5.5 w-5.5" strokeWidth={ICON_STROKE} aria-hidden />
        </span>
      ) : null}
      <p className="relative text-lg/7 font-normal tracking-[-0.01em] text-slate-900">{title}</p>
      {description ? <p className="relative mx-auto mt-1 max-w-xl text-sm text-slate-600">{description}</p> : null}
      {action ? <div className="relative mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * Recuento bajo la barra de filtros. `limit` es el tope de filas que devuelve el servicio: al
 * alcanzarlo se avisa de que puede haber más, en vez de presentar el tope como total.
 */
export function ResultCount({
  count,
  noun,
  filtered,
  clearHref,
  limit = 200,
}: {
  count: number;
  noun: [singular: string, plural: string];
  filtered: boolean;
  clearHref: string;
  limit?: number;
}) {
  if (count === 0 && !filtered) return null;
  return (
    <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px]/5 text-slate-500" aria-live="polite">
      <span>
        <span className="font-semibold text-slate-700 tabular-nums">{count}</span> {count === 1 ? noun[0] : noun[1]}
        {filtered ? " con estos filtros" : ""}
        {count >= limit ? ` (se muestran los primeros ${limit}; usa los filtros para acotar)` : ""}
      </span>
      {filtered ? (
        <Link href={clearHref} className="inline-flex items-center gap-1 font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline">
          <X className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden />
          Limpiar filtros
        </Link>
      ) : null}
    </p>
  );
}

const noticeTones = {
  blue: { box: "border-blue-200 bg-blue-50/70 text-blue-900", icon: Info, iconColor: "text-blue-600", body: "text-blue-800" },
  yellow: { box: "border-amber-200 bg-amber-50/70 text-amber-900", icon: TriangleAlert, iconColor: "text-amber-600", body: "text-amber-800" },
  red: { box: "border-red-200 bg-red-50/70 text-red-900", icon: CircleAlert, iconColor: "text-red-600", body: "text-red-800" },
  green: { box: "border-emerald-200 bg-emerald-50/70 text-emerald-900", icon: CircleCheck, iconColor: "text-emerald-600", body: "text-emerald-800" },
} as const;

export function Notice({ tone = "blue", title, children }: { tone?: "blue" | "yellow" | "red" | "green"; title?: string; children: ReactNode }) {
  const style = noticeTones[tone];
  const Icon = style.icon;
  return (
    <div className={clsx("flex gap-3 rounded-card border px-4 py-3 text-sm/5", style.box)} role={tone === "red" ? "alert" : "status"}>
      <Icon aria-hidden className={clsx("mt-0.5 h-4 w-4 shrink-0", style.iconColor)} strokeWidth={ICON_STROKE} />
      <div className="min-w-0 flex-1 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded [&_code]:bg-white/70 [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[12px]">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={clsx(title && "mt-0.5", style.body)}>{children}</div>
      </div>
    </div>
  );
}

/** Oculta una columna secundaria por debajo de un punto de ruptura (clases literales para Tailwind). */
type HideBelow = "sm" | "md" | "lg";
const hideBelowClass: Record<HideBelow, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
};

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="surface table-scroll">
      <table className="min-w-full text-[13px]/5 [&_tbody_tr]:border-t [&_tbody_tr]:border-slate-200/80 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-slate-50/70">{children}</table>
    </div>
  );
}

export function Th({ children, className, hideBelow }: { children?: ReactNode; className?: string; hideBelow?: HideBelow }) {
  return (
    <th
      scope="col"
      className={clsx(
        "h-9 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-left text-xs/5 font-medium whitespace-nowrap text-slate-500 sm:px-4",
        hideBelow && hideBelowClass[hideBelow],
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, hideBelow }: { children?: ReactNode; className?: string; hideBelow?: HideBelow }) {
  return <td className={clsx("px-3 py-3 align-top text-slate-700 sm:px-4", hideBelow && hideBelowClass[hideBelow], className)}>{children}</td>;
}

/** Enlace principal de una fila de tabla: texto principal en reposo, color de marca al pasar el ratón. */
export function TableLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={clsx(
        "rounded-sm font-medium text-slate-900 decoration-brand-300 underline-offset-2 transition-colors hover:text-brand-700 hover:underline",
        className,
      )}
      {...props}
    />
  );
}

const statTones = {
  default: { box: "", icon: undefined, iconColor: "text-slate-400", srLabel: null },
  warning: {
    box: "border-amber-200 bg-amber-50/40",
    icon: TriangleAlert,
    iconColor: "text-amber-600",
    srLabel: "Advertencia: ",
  },
  danger: {
    box: "border-red-200 bg-red-50/40",
    icon: CircleAlert,
    iconColor: "text-red-600",
    srLabel: "Alerta: ",
  },
} as const;

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  icon,
  inset = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "warning" | "danger";
  /** Icono junto a la etiqueta. Con tono warning/danger, por defecto se usa el icono del tono. */
  icon?: LucideIcon;
  /** Dentro de otra tarjeta: fondo suave sin sombra, para no anidar tarjetas. */
  inset?: boolean;
}) {
  const style = statTones[tone];
  const Icon = icon ?? style.icon;
  return (
    <div className={clsx("relative flex h-full flex-col overflow-hidden p-4", inset ? "rounded-lg border border-slate-200/70 bg-slate-50" : "surface", style.box)}>
      <div className="flex items-start gap-1.5">
        {Icon ? <Icon aria-hidden className={clsx("mt-0.5 h-4 w-4 shrink-0", style.iconColor)} strokeWidth={ICON_STROKE} /> : null}
        <p className="text-[13px]/5 font-medium text-pretty text-slate-600">
          {style.srLabel ? <span className="sr-only">{style.srLabel}</span> : null}
          {label}
        </p>
      </div>
      <p className="mt-2 text-[1.75rem]/8 font-light tracking-[-0.02em] text-slate-900 tabular-nums [overflow-wrap:anywhere]">{value}</p>
      {hint ? <p className="mt-1 text-xs/5 text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function DescriptionList({ items, columns = 2 }: {
  items: { term: string; value: ReactNode; /** Ocupa las dos columnas. */ wide?: boolean }[];
  /** 1 = en columna (para tarjetas laterales estrechas). */
  columns?: 1 | 2;
}) {
  return (
    <dl className={clsx("grid grid-cols-1 gap-x-8 gap-y-5", columns === 2 && "sm:grid-cols-2")}>
      {items.map((item) => (
        <div key={item.term} className={item.wide ? "sm:col-span-2" : undefined}>
          <dt className="text-xs/5 font-medium text-slate-500">{item.term}</dt>
          <dd className="mt-1 text-sm/6 whitespace-pre-line text-pretty text-slate-900">{item.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Ruta de pasos conectados (embudos y flujos): hechos en índigo, el siguiente en rubí, igual que la
 * «ruta a tu primera venta» del menú. En móvil va en vertical; desde sm, en fila.
 */
export function RouteSteps({ label, steps }: {
  label: string;
  steps: { key: string; title: ReactNode; meta?: ReactNode; badges?: ReactNode; done?: boolean; current?: boolean }[];
}) {
  return (
    <ol aria-label={label} className="grid grid-cols-1 sm:auto-cols-fr sm:grid-flow-col sm:gap-4">
      {steps.map((step, i) => (
        <li key={step.key} className="flex min-w-0 gap-3 sm:flex-col sm:gap-3" aria-current={step.current ? "step" : undefined}>
          <div className="flex shrink-0 flex-col items-center sm:flex-row">
            <span
              className={clsx(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums",
                step.done ? "bg-brand-600 text-white shadow-[0_1px_3px_rgb(46_43_140/0.3)]" : step.current ? "bg-white text-acento-600 ring-2 ring-acento-500" : "bg-white text-brand-700 ring-1 ring-brand-200",
              )}
            >
              {step.done ? <Check aria-hidden className="h-4 w-4" strokeWidth={2.25} /> : i + 1}
              {step.done ? <span className="sr-only">Paso {i + 1} hecho</span> : null}
            </span>
            {i < steps.length - 1 ? (
              <span aria-hidden className={clsx("my-1 min-h-4 w-0.5 flex-1 rounded-full sm:mx-2 sm:my-0 sm:h-0.5 sm:min-h-0 sm:w-auto", step.done ? "bg-brand-400" : "bg-brand-100")} />
            ) : null}
          </div>
          <div className="min-w-0 flex-1 pb-5 sm:pb-0">
            <p className="text-sm/5 font-medium text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
            {step.meta ? <p className="mt-0.5 text-xs/5 text-slate-500">{step.meta}</p> : null}
            {step.badges ? <div className="mt-2 flex flex-wrap gap-1.5">{step.badges}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

// --- Procesos por pasos y resultados de tareas ---

export type StepState = "PENDING" | "RUNNING" | "WAITING" | "SUCCEEDED" | "FAILED" | "SKIPPED";

const STEP_INDICATOR: Record<StepState, { icon: LucideIcon; className: string; tone: Tone }> = {
  PENDING: { icon: Circle, className: "bg-white text-slate-400 ring-slate-300", tone: "gray" },
  RUNNING: { icon: LoaderCircle, className: "bg-blue-50 text-blue-600 ring-blue-200", tone: "blue" },
  WAITING: { icon: Hourglass, className: "bg-amber-50 text-amber-600 ring-amber-200", tone: "yellow" },
  SUCCEEDED: { icon: Check, className: "bg-emerald-50 text-emerald-600 ring-emerald-200", tone: "green" },
  FAILED: { icon: X, className: "bg-red-50 text-red-600 ring-red-200", tone: "red" },
  SKIPPED: { icon: Minus, className: "bg-slate-50 text-slate-400 ring-slate-200", tone: "gray" },
};

/** Tono de insignia para el estado de un paso (también para resúmenes fuera de la lista). */
export function stepTone(state: StepState): Tone {
  return STEP_INDICATOR[state].tone;
}

/**
 * Lista vertical de pasos con estado (forma + color + texto), mensaje, error y enlace. El paso actual
 * (el primero sin terminar) lleva `aria-current="step"` y un anillo más grueso.
 */
export function StepList({
  label,
  steps,
}: {
  label: string;
  steps: {
    key: string;
    title: string;
    state: StepState;
    /** Texto ya traducido (labels.ts). */
    stateLabel: string;
    simulated?: boolean;
    message?: ReactNode;
    /** Texto ya saneado en el servicio. */
    error?: string | null;
    href?: { href: string; label: string } | null;
  }[];
}) {
  const current = steps.findIndex((s) => s.state !== "SUCCEEDED" && s.state !== "SKIPPED");
  return (
    <ol aria-label={label} className="relative">
      {steps.map((step, index) => {
        const indicator = STEP_INDICATOR[step.state];
        const Icon = indicator.icon;
        const isCurrent = index === current;
        const last = index === steps.length - 1;
        // La unión se pinta en verde solo si este paso y todos los anteriores están terminados.
        const joinDone = current === -1 || index < current;
        const runLink = step.href ? (
          <Link
            href={step.href.href}
            className="inline-flex min-h-10 items-center rounded-sm text-xs/5 font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline sm:min-h-0"
          >
            {step.href.label}
          </Link>
        ) : null;
        return (
          <li key={step.key} aria-current={isCurrent ? "step" : undefined} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0">
            {last ? null : (
              <span
                aria-hidden
                className={clsx("absolute top-9 bottom-1 left-4 w-px -translate-x-1/2", joinDone ? "bg-emerald-300" : "bg-slate-200")}
              />
            )}
            <span aria-hidden className={clsx("relative z-10 flex h-8 w-8 items-center justify-center rounded-full ring-inset", isCurrent ? "ring-2" : "ring-1", indicator.className)}>
              <Icon className={clsx("h-4 w-4", step.state === "RUNNING" && "animate-spin")} strokeWidth={ICON_STROKE} />
            </span>
            <div className="min-w-0 pt-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="text-sm/5 font-semibold text-slate-900">
                  <span className="sr-only">Paso {index + 1} de {steps.length}: </span>
                  {step.title}
                </p>
                <Badge dot tone={indicator.tone}>{step.stateLabel}</Badge>
                <SimulatedBadge simulated={Boolean(step.simulated)} />
                {/* En escritorio, el enlace va en la fila del título; en móvil, debajo del mensaje. */}
                {runLink ? <span className="ml-auto max-sm:hidden">{runLink}</span> : null}
              </div>
              {step.message ? <div className="mt-1 text-[13px]/5 text-pretty text-slate-600">{step.message}</div> : null}
              {runLink ? <div className="mt-1 sm:hidden">{runLink}</div> : null}
              {step.error ? (
                <p className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-[13px]/5 text-red-800">
                  <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={ICON_STROKE} />
                  <span>
                    <span className="sr-only">Error: </span>
                    {step.error}
                  </span>
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

type ResultLineTone = "gray" | "yellow" | "red";

function ResultLineIcon({ tone, small }: { tone: ResultLineTone; small?: boolean }) {
  const size = small ? "mt-0.5 h-3.5 w-3.5 shrink-0" : "mt-0.5 h-4 w-4 shrink-0";
  if (tone === "yellow") return <TriangleAlert aria-hidden className={clsx(size, "text-amber-600")} strokeWidth={ICON_STROKE} />;
  if (tone === "red") return <CircleAlert aria-hidden className={clsx(size, "text-red-600")} strokeWidth={ICON_STROKE} />;
  return <Dot aria-hidden className={clsx(size, "text-slate-400")} strokeWidth={ICON_STROKE} />;
}

const LINE_PREFIX: Record<ResultLineTone, string | null> = { gray: null, yellow: "Aviso: ", red: "Error: " };

/**
 * Recuentos y notas legibles de un resultado ya interpretado (`describeJobResult`). `compact` es para
 * celdas de tabla: recuentos en una línea y como máximo tres notas.
 */
export function JobResultSummary({
  counts,
  lines,
  empty,
  density = "comfortable",
}: {
  counts: { label: string; value: number }[];
  lines: { text: string; tone?: ResultLineTone; action?: ReactNode }[];
  empty?: string;
  density?: "comfortable" | "compact";
}) {
  if (density === "compact") {
    const shown = lines.slice(0, 3);
    const hidden = lines.length - shown.length;
    return (
      <div className="flex flex-col gap-1 text-xs/5">
        {counts.length ? <p className="text-slate-600 tabular-nums">{counts.map((c) => `${c.label}: ${c.value}`).join(" · ")}</p> : null}
        {shown.length ? (
          <ul className="flex flex-col gap-0.5">
            {shown.map((line, i) => {
              const tone = line.tone ?? "gray";
              return (
                <li key={i} className={clsx("flex items-start gap-1.5 text-pretty", tone === "red" ? "text-red-700" : tone === "yellow" ? "text-amber-800" : "text-slate-600")}>
                  <ResultLineIcon tone={tone} small />
                  <span className="min-w-0">
                    {LINE_PREFIX[tone] ? <span className="sr-only">{LINE_PREFIX[tone]}</span> : null}
                    {line.text}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        {hidden > 0 ? <p className="text-slate-500">y {hidden} {hidden === 1 ? "nota más" : "notas más"}</p> : null}
        {!counts.length && !lines.length ? <p className="text-slate-500">{empty ?? "Sin notas."}</p> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {counts.length ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-2">
          {counts.map((c) => (
            <div key={c.label} className="flex items-baseline gap-1.5">
              <dt className="text-xs/5 text-slate-500">{c.label}</dt>
              <dd className="text-sm/5 font-semibold text-slate-900 tabular-nums">{c.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {lines.length ? (
        <ul className="flex flex-col divide-y divide-slate-200/80 border-t border-slate-200/80">
          {lines.map((line, i) => {
            const tone = line.tone ?? "gray";
            return (
              <li key={i} className="flex items-start gap-2.5 py-2.5 text-[13px]/5">
                <ResultLineIcon tone={tone} />
                <div className="min-w-0 flex-1">
                  <p className={clsx("text-pretty", tone === "red" ? "text-red-800" : tone === "yellow" ? "text-amber-900" : "text-slate-700")}>
                    {LINE_PREFIX[tone] ? <span className="sr-only">{LINE_PREFIX[tone]}</span> : null}
                    {line.text}
                  </p>
                  {line.action ? <div className="mt-2 flex flex-wrap gap-2 max-sm:[&_.btn]:w-full max-sm:[&>*]:w-full">{line.action}</div> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[13px]/5 text-slate-500">{empty ?? "Sin notas."}</p>
      )}
    </div>
  );
}
