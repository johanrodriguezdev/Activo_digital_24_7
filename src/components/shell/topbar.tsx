"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  BadgeCheck,
  Bell,
  CalendarClock,
  ChevronDown,
  CircleCheck,
  Filter,
  FlaskConical,
  LogOut,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  Package,
  PanelsTopLeft,
  Plus,
  Send,
  Settings,
  ShoppingBag,
  Sparkles,
  Tag,
  Target,
  UserRound,
  Users,
} from "lucide-react";
import clsx from "clsx";
import { initials } from "@/lib/initials";
import { useDismiss } from "./use-dismiss";

export interface TopbarNotification {
  id: string;
  kind: "approval" | "flow" | "conversation" | "draft" | "task";
  title: string;
  detail: string;
  href: string;
  when: string;
  urgent: boolean;
}

export interface TopbarProps {
  user: { name: string; email: string };
  organizationName: string;
  roleLabel: string;
  canWrite: boolean;
  canManageSettings: boolean;
  notifications: { total: number; items: TopbarNotification[] };
  signOutAction: () => Promise<void>;
}

const CREATE_GROUPS: { title: string; items: { href: string; label: string; hint: string; icon: LucideIcon }[] }[] = [
  {
    title: "Vender",
    items: [
      { href: "/productos/nuevo", label: "Producto", hint: "Punto de partida del flujo con IA", icon: Package },
      { href: "/ofertas/nueva", label: "Oferta", hint: "Precio, promesa y condiciones", icon: Tag },
      { href: "/embudos/nuevo", label: "Embudo", hint: "Páginas en orden hasta el pago", icon: Filter },
      { href: "/paginas/nueva", label: "Página de venta", hint: "Desde una oferta aprobada", icon: PanelsTopLeft },
      { href: "/campanas/nueva", label: "Campaña", hint: "Anuncios y mensajes en borrador", icon: Megaphone },
    ],
  },
  {
    title: "Registrar",
    items: [
      { href: "/prospectos/nuevo", label: "Prospecto", hint: "Alguien interesado", icon: Target },
      { href: "/contactos/nuevo", label: "Contacto", hint: "Cliente o persona conocida", icon: Users },
      { href: "/pedidos/nuevo", label: "Pedido", hint: "Una venta cobrada o pendiente", icon: ShoppingBag },
      { href: "/investigaciones/nuevo", label: "Investigación", hint: "Validar un mercado", icon: FlaskConical },
    ],
  },
];

const KIND_ICON: Record<TopbarNotification["kind"], LucideIcon> = {
  approval: BadgeCheck,
  flow: Sparkles,
  conversation: MessagesSquare,
  draft: Send,
  task: CalendarClock,
};

// En móvil los menús ocupan el ancho de la pantalla bajo la barra; en escritorio cuelgan del botón.
const PANEL = "z-50 rounded-lg border border-slate-200 bg-white shadow-xl shadow-slate-900/10 max-lg:fixed max-lg:inset-x-3 max-lg:top-14 lg:absolute lg:top-full lg:right-0 lg:mt-2";
const ICON_BUTTON = "relative flex h-10 w-10 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 aria-expanded:bg-slate-100 aria-expanded:text-slate-900";

/** Estado de un menú desplegable: abierto, cerrar y alternar. */
function useMenuState() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((v) => !v), []);
  return [open, close, toggle] as const;
}

function CreateMenu() {
  const [open, close, toggle] = useMenuState();
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} className="lg:relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="menu"
        className="btn btn-primary btn-sm max-lg:h-10 max-lg:w-10 max-lg:px-0"
      >
        <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
        <span className="max-lg:sr-only">Crear</span>
        <ChevronDown className="-mr-0.5 h-3.5 w-3.5 opacity-70 max-lg:hidden" aria-hidden />
      </button>
      {open ? (
        <div role="menu" className={clsx(PANEL, "p-1.5 lg:w-[21rem]")}>
          {CREATE_GROUPS.map((group, index) => (
            <div key={group.title} className={clsx(index > 0 && "mt-1 border-t border-slate-100 pt-1")}>
              <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{group.title}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} role="menuitem" onClick={close} className="flex items-center gap-3 rounded-md px-2.5 py-2 hover:bg-slate-100">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600 ring-1 ring-brand-100">
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900">{item.label}</span>
                      <span className="block truncate text-xs text-slate-500">{item.hint}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NotificationsMenu({ notifications }: Pick<TopbarProps, "notifications">) {
  const [open, close, toggle] = useMenuState();
  const ref = useDismiss(open, close);
  const { total, items } = notifications;
  const badge = total > 99 ? "99+" : String(total);
  return (
    <div ref={ref} className="lg:relative">
      <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="dialog" className={ICON_BUTTON}>
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
        {total > 0 ? (
          <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-acento-600 px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-white" aria-hidden>
            {badge}
          </span>
        ) : null}
        <span className="sr-only">{total > 0 ? `Avisos: ${total} pendientes` : "Avisos: nada pendiente"}</span>
      </button>
      {open ? (
        <div role="dialog" aria-label="Avisos" className={clsx(PANEL, "flex max-h-[min(32rem,calc(100dvh-5rem))] flex-col lg:w-[24rem]")}>
          <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Avisos</p>
            <p className="text-xs text-slate-500 tabular-nums">{total === 0 ? "Nada pendiente" : total === 1 ? "1 pendiente" : `${total} pendientes`}</p>
          </div>
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <CircleCheck className="h-6 w-6 text-emerald-600" strokeWidth={1.75} aria-hidden />
              <p className="text-sm font-medium text-slate-900">Todo al día</p>
              <p className="text-xs text-slate-500">Aquí verás aprobaciones, flujos de IA detenidos, clientes que esperan respuesta y seguimientos vencidos.</p>
            </div>
          ) : (
            <ul className="flex-1 overflow-y-auto p-1.5">
              {items.map((item) => {
                const Icon = KIND_ICON[item.kind];
                return (
                  <li key={item.id}>
                    <Link href={item.href} onClick={close} className="flex gap-3 rounded-md px-2.5 py-2.5 hover:bg-slate-100">
                      <span className={clsx("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md ring-1", item.urgent ? "bg-acento-100/60 text-acento-600 ring-acento-200" : "bg-slate-50 text-slate-500 ring-slate-200")}>
                        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">{item.title}</span>
                          <span className="shrink-0 text-[11px] text-slate-500">{item.when}</span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs leading-4.5 text-slate-600">{item.detail}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-slate-100 p-1.5">
            <Link href="/aprobaciones" onClick={close} className="flex items-center justify-center rounded-md px-3 py-2 text-[13px] font-medium text-brand-700 hover:bg-brand-50">
              Ir a aprobaciones
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AccountMenu({ user, organizationName, roleLabel, canManageSettings, signOutAction }: Omit<TopbarProps, "canWrite" | "notifications">) {
  const [open, close, toggle] = useMenuState();
  const ref = useDismiss(open, close);
  return (
    <div ref={ref} className="lg:relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex h-10 items-center gap-2 rounded-md px-1 transition-colors hover:bg-slate-100 aria-expanded:bg-slate-100 lg:pr-2"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-linear-135 from-brand-500 to-brand-700 text-[12px] font-semibold text-white ring-2 ring-white shadow-xs">
          {initials(user.name)}
        </span>
        <span className="hidden max-w-36 min-w-0 text-left xl:block">
          <span className="block truncate text-[13px] leading-4 font-medium text-slate-900">{user.name}</span>
          <span className="block truncate text-[11px] leading-4 text-slate-500">{roleLabel}</span>
        </span>
        <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 lg:block" aria-hidden />
        <span className="sr-only">Menú de {user.name}</span>
      </button>
      {open ? (
        <div role="menu" className={clsx(PANEL, "p-1.5 lg:w-80")}>
          <div className="flex items-center gap-3 border-b border-slate-100 px-2.5 pt-1.5 pb-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-linear-135 from-brand-500 to-brand-700 text-sm font-semibold text-white">{initials(user.name)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-900">{user.name}</span>
              <span className="block truncate text-xs text-slate-500">{user.email}</span>
              <span className="mt-0.5 block truncate text-xs text-slate-500">{organizationName} · {roleLabel}</span>
            </span>
          </div>
          <div className="py-1">
            <Link href="/cuenta" role="menuitem" onClick={close} className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-100">
              <UserRound className="h-4 w-4 text-slate-400" aria-hidden /> Mi cuenta
            </Link>
            {canManageSettings ? (
              <Link href="/admin" role="menuitem" onClick={close} className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-100">
                <Settings className="h-4 w-4 text-slate-400" aria-hidden /> Configuración
              </Link>
            ) : null}
          </div>
          <form action={signOutAction} className="border-t border-slate-100 pt-1">
            <button type="submit" role="menuitem" className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-red-700 hover:bg-red-50">
              <LogOut className="h-4 w-4" aria-hidden /> Cerrar sesión
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/** Acciones de la barra superior: crear, avisos y cuenta. Se usa en escritorio y en la barra móvil. */
export function TopbarActions(props: TopbarProps) {
  return (
    <div className="flex items-center gap-1 lg:gap-2">
      {props.canWrite ? <CreateMenu /> : null}
      <NotificationsMenu notifications={props.notifications} />
      <span className="mx-1 hidden h-6 w-px bg-line lg:block" aria-hidden />
      <AccountMenu {...props} />
    </div>
  );
}
