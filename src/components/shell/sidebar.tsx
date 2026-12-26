"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronsUpDown, Menu, PanelLeftClose, X } from "lucide-react";
import clsx from "clsx";
import { initials } from "@/lib/initials";
import { BrandMark } from "./brand-mark";
import { activeHref, NAVIGATION, SIDEBAR_COOKIE } from "./nav";
import { useDismiss } from "./use-dismiss";

export interface SidebarProps {
  organization: { id: string; name: string };
  roleLabel: string;
  organizations: { id: string; name: string; roleLabel: string }[];
  /** Avance hacia la primera venta real (pasos del panel). */
  progress: { done: number; total: number; next: { label: string; href: string } | null };
  initialCollapsed: boolean;
  /** Acciones de la barra superior (crear, avisos, cuenta) que en móvil van junto al botón de menú. */
  mobileActions: ReactNode;
  switchOrganizationAction: (organizationId: string) => Promise<void>;
}

function LogoMark() {
  return <BrandMark size={28} />;
}

function Logo({ collapsed }: { collapsed: boolean }) {
  return (
    <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 rounded-lg" aria-label="AI Revenue OS, ir al panel">
      <LogoMark />
      {collapsed ? null : <span className="truncate text-[15px] font-semibold tracking-tight text-slate-900 max-[400px]:sr-only">AI Revenue OS</span>}
    </Link>
  );
}

function OrganizationSwitcher({ organization, roleLabel, organizations, collapsed, switchOrganizationAction }: Pick<SidebarProps, "organization" | "roleLabel" | "organizations" | "switchOrganizationAction"> & { collapsed: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const multiple = organizations.length > 1;
  const badge = (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-200/80 text-[11px] font-semibold text-slate-700">{initials(organization.name)}</span>
  );
  const content = (
    <>
      {badge}
      {collapsed ? null : (
        <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-[13px] leading-4 font-medium text-slate-900">{organization.name}</span>
          <span className="block truncate text-[11px] leading-4 text-slate-500">{roleLabel}</span>
        </span>
      )}
      {multiple && !collapsed ? <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden /> : null}
    </>
  );
  const boxClass = clsx("flex w-full items-center gap-2.5 rounded-lg border border-transparent p-1.5", collapsed && "justify-center border-transparent bg-transparent p-0");
  if (!multiple) return <div className={boxClass} title={collapsed ? `${organization.name} · ${roleLabel}` : undefined}>{content}</div>;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? `${organization.name} · ${roleLabel}` : undefined}
        className={clsx(boxClass, "transition-colors hover:border-line hover:bg-white")}
      >
        {content}
        <span className="sr-only">Cambiar de organización</span>
      </button>
      {open ? (
        <div role="menu" className={clsx("absolute z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10", collapsed ? "left-full top-0 ml-3 mt-0" : "left-0 top-full")}>
          <p className="px-2.5 py-1.5 text-xs font-medium text-slate-500">Tus organizaciones</p>
          {organizations.map((o) => (
            <form key={o.id} action={switchOrganizationAction.bind(null, o.id)}>
              <button type="submit" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-slate-100">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-semibold text-slate-700">{initials(o.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{o.name}</span>
                  <span className="block text-xs text-slate-500">{o.roleLabel}</span>
                </span>
                {o.id === organization.id ? <Check className="h-4 w-4 text-brand-600" aria-label="Activa" /> : null}
              </button>
            </form>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NavLinks({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = activeHref(pathname);
  // Abierto si la página actual está dentro, salvo que la persona lo haya plegado o desplegado.
  const [advanced, setAdvanced] = useState<boolean | null>(null);
  const showAdvanced = advanced ?? NAVIGATION.some((g) => g.advanced && g.items.some((i) => i.href === current));
  return (
    <nav aria-label="Navegación principal" className="flex flex-col">
      {NAVIGATION.map((group, index) => (
        // Cada grupo va separado del anterior por una línea a todo el ancho.
        <div key={group.title} className={clsx(collapsed ? "-mx-2 px-2" : "-mx-3 px-3", index > 0 && "mt-4")}>
          {collapsed ? null : group.advanced ? (
            <button type="button" aria-expanded={showAdvanced} aria-controls="nav-avanzado" onClick={() => setAdvanced(!showAdvanced)} className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs/5 font-medium text-slate-600 hover:bg-slate-200/50 hover:text-slate-900">
              {group.title}
              <ChevronDown className={clsx("h-4 w-4 text-slate-400 transition-transform", showAdvanced && "rotate-180")} strokeWidth={1.75} aria-hidden />
            </button>
          ) : (
            <p className="px-2.5 pb-1 text-xs/5 font-medium text-slate-500">{group.title}</p>
          )}
          <ul id={group.advanced ? "nav-avanzado" : undefined} hidden={group.advanced && !collapsed && !showAdvanced} className={clsx("flex-col gap-px", group.advanced && !collapsed && !showAdvanced ? "hidden" : "flex")}>
            {group.items.map((item) => {
              const active = item.href === current;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    className={clsx(
                      "group relative flex items-center gap-2.5 rounded-md text-[13.5px] leading-5 transition-colors",
                      collapsed ? "mx-auto h-9 w-9 justify-center" : "px-2.5 py-1.5",
                      active ? "bg-white font-medium text-slate-900 shadow-xs ring-1 ring-line" : "text-slate-600 hover:bg-slate-200/50 hover:text-slate-900",
                    )}
                  >
                    <Icon
                      strokeWidth={1.75}
                      className={clsx("h-4 w-4 shrink-0", active ? "text-brand-600" : "text-slate-400 group-hover:text-slate-600")}
                      aria-hidden
                    />
                    {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Ruta a la primera venta: un peldaño por paso del panel. Hechos en índigo, el siguiente en
 * rubí y el resto apagados. Lleva al paso siguiente; al completarse, al panel.
 */
function SaleRoute({ progress, collapsed, onNavigate }: { progress: SidebarProps["progress"]; collapsed: boolean; onNavigate?: () => void }) {
  const { done, total, next } = progress;
  const summary = next ? `Ruta a tu primera venta: ${done} de ${total} pasos. Siguiente: ${next.label}` : "Ruta a tu primera venta completada";
  const steps = Array.from({ length: total }, (_, i) => (i < done ? "done" : i === done ? "current" : "todo"));
  if (collapsed) {
    return (
      <Link
        href={next?.href ?? "/dashboard"}
        onClick={onNavigate}
        title={summary}
        className="mx-auto flex h-9 w-9 items-center justify-center rounded-md text-[11px] font-semibold text-brand-700 tabular-nums ring-1 ring-brand-200 transition-colors hover:bg-brand-50"
      >
        <span aria-hidden>{done}/{total}</span>
        <span className="sr-only">{summary}</span>
      </Link>
    );
  }
  return (
    <Link href={next?.href ?? "/dashboard"} onClick={onNavigate} className="group block rounded-xl border border-line bg-white p-3 transition-shadow hover:shadow-card-hover">
      <span className="flex items-baseline justify-between gap-2" aria-hidden>
        <span className="text-[13px] font-semibold text-slate-900">{next ? "Ruta a tu primera venta" : "Primera venta registrada"}</span>
        <span className="text-[11px] font-medium text-brand-700 tabular-nums">{done}/{total}</span>
      </span>
      <span className="mt-2.5 flex items-end gap-1" aria-hidden>
        {steps.map((state, i) => (
          <span
            key={i}
            className={clsx("flex-1 rounded-sm", state === "done" ? "bg-brand-600" : state === "current" ? "bg-acento-500" : "bg-slate-200")}
            style={{ height: 6 + i * 2.5 }}
          />
        ))}
      </span>
      {next ? (
        <span className="mt-2.5 block text-[12px] leading-4 text-slate-600 group-hover:text-slate-900" aria-hidden>
          Siguiente: <span className="font-medium text-slate-900">{next.label}</span>
        </span>
      ) : null}
      <span className="sr-only">{summary}</span>
    </Link>
  );
}

/** Barra lateral: contraíble en escritorio (se recuerda en una cookie) y panel deslizante en móvil. */
export function Sidebar(props: SidebarProps) {
  const [collapsed, setCollapsed] = useState(props.initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggle = useCallback(() => setCollapsed((value) => !value), []);

  // La preferencia se guarda en una cookie para que el servidor pinte ya el ancho correcto.
  useEffect(() => {
    document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }, [collapsed]);

  // Atajo de teclado Ctrl/⌘ + B para contraer o expandir.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);

  // El panel móvil se cierra con Escape (y al navegar, desde los enlaces) y bloquea el desplazamiento del fondo.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [mobileOpen]);

  return (
    <>
      {/* Móvil: barra superior y panel deslizante. */}
      <div className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-app/90 px-3 backdrop-blur sm:px-4 lg:hidden">
        <Logo collapsed={false} />
        <div className="ml-auto">{props.mobileActions}</div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav"
          className="-mr-1 flex h-10 w-10 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <Menu className="h-5 w-5" aria-hidden />
          <span className="sr-only">Abrir menú</span>
        </button>
      </div>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-[fade-in_150ms_ease-out] bg-black/50" onClick={() => setMobileOpen(false)} aria-hidden />
          <div id="mobile-nav" role="dialog" aria-modal="true" aria-label="Menú" className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] animate-[slide-in_200ms_ease-out] flex-col bg-app shadow-2xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
              <Logo collapsed={false} />
              <button type="button" onClick={() => setMobileOpen(false)} className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900">
                <X className="h-4.5 w-4.5" aria-hidden />
                <span className="sr-only">Cerrar menú</span>
              </button>
            </div>
            <div className="flex shrink-0 flex-col gap-3 border-b border-line p-3">
              <OrganizationSwitcher {...props} collapsed={false} />
              <SaleRoute progress={props.progress} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-3">
              <NavLinks collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Escritorio. */}
      <aside
        className={clsx(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-app transition-[width] duration-200 ease-out lg:flex",
          collapsed ? "w-16" : "w-64",
        )}
        aria-label="Barra lateral"
      >
        <div className={clsx("flex h-14 shrink-0 items-center gap-2", collapsed ? "justify-center" : "justify-between px-4")}>
          {collapsed ? (
            // Contraído: el propio logo expande el menú, sin un botón aparte.
            <button
              type="button"
              onClick={toggle}
              title="Expandir menú (Ctrl+B)"
              className="rounded-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <LogoMark />
              <span className="sr-only">Expandir menú</span>
            </button>
          ) : (
            <>
              <Logo collapsed={false} />
              <button
                type="button"
                onClick={toggle}
                title="Contraer menú (Ctrl+B)"
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                <span className="sr-only">Contraer menú</span>
              </button>
            </>
          )}
        </div>
        <div className={clsx("flex shrink-0 flex-col gap-3 pb-3", collapsed ? "px-2" : "px-3")}>
          <OrganizationSwitcher {...props} collapsed={collapsed} />
          <SaleRoute progress={props.progress} collapsed={collapsed} />
        </div>
        <div className={clsx("flex-1 overflow-x-hidden overflow-y-auto border-t border-line py-4 [scrollbar-width:thin]", collapsed ? "px-2" : "px-3")}>
          <NavLinks collapsed={collapsed} />
        </div>
      </aside>
    </>
  );
}
