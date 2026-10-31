import {
  BadgeCheck,
  Bot,
  Filter,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  Megaphone,
  MessagesSquare,
  Package,
  PanelsTopLeft,
  Receipt,
  Settings,
  ShoppingBag,
  Tag,
  Target,
  TrendingUp,
  Truck,
  Users,
  Workflow,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { title: string; items: NavItem[] };

export const NAVIGATION: NavGroup[] = [
  {
    title: "General",
    items: [
      { href: "/dashboard", label: "Panel", icon: LayoutDashboard },
      { href: "/aprobaciones", label: "Aprobaciones", icon: BadgeCheck },
    ],
  },
  {
    title: "Mercado y oferta",
    items: [
      { href: "/investigaciones", label: "Investigaciones", icon: FlaskConical },
      { href: "/productos", label: "Productos", icon: Package },
      { href: "/proveedores", label: "Proveedores", icon: Truck },
      { href: "/ofertas", label: "Ofertas", icon: Tag },
      { href: "/paginas", label: "Páginas de venta", icon: PanelsTopLeft },
      { href: "/embudos", label: "Embudos", icon: Filter },
      { href: "/campanas", label: "Campañas", icon: Megaphone },
    ],
  },
  {
    title: "Ventas",
    items: [
      { href: "/prospectos", label: "Prospectos", icon: Target },
      { href: "/contactos", label: "Contactos", icon: Users },
      { href: "/prospectos/tareas", label: "Seguimientos", icon: ListChecks },
      { href: "/conversaciones", label: "Conversaciones", icon: MessagesSquare },
    ],
  },
  {
    title: "Finanzas",
    items: [
      { href: "/pedidos", label: "Pedidos", icon: ShoppingBag },
      { href: "/gastos", label: "Gastos", icon: Receipt },
      { href: "/analitica", label: "Rentabilidad", icon: TrendingUp },
    ],
  },
  {
    title: "Operación",
    items: [
      { href: "/agentes", label: "Agentes IA", icon: Bot },
      { href: "/tareas", label: "Tareas automáticas", icon: Workflow },
      { href: "/admin", label: "Administración", icon: Settings },
    ],
  },
];

/** Enlace activo: el más específico que coincide (así «Seguimientos» no marca también «Prospectos»). */
export function activeHref(pathname: string): string | null {
  let best: string | null = null;
  for (const group of NAVIGATION) {
    for (const item of group.items) {
      const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (match && (!best || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}

export const SIDEBAR_COOKIE = "aros_sidebar";
