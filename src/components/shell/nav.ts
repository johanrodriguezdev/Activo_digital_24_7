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
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  Truck,
  Users,
  Workflow,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { title: string; items: NavItem[]; /** Plegado: los agentes lo gestionan y solo se abre para revisar a mano. */ advanced?: boolean };

export const NAVIGATION: NavGroup[] = [
  {
    title: "Tu día a día",
    items: [
      { href: "/dashboard/command-center", label: "Centro de mando", icon: Sparkles },
      { href: "/dashboard", label: "Panel", icon: LayoutDashboard },
      { href: "/aprobaciones", label: "Aprobaciones", icon: BadgeCheck },
      { href: "/productos", label: "Productos", icon: Package },
      { href: "/embudos", label: "Embudos", icon: Filter },
      { href: "/prospectos", label: "Prospectos", icon: Target },
      { href: "/pedidos", label: "Pedidos", icon: ShoppingBag },
      { href: "/analitica", label: "Rentabilidad", icon: TrendingUp },
    ],
  },
  {
    title: "Avanzado",
    advanced: true,
    items: [
      { href: "/investigaciones", label: "Investigaciones", icon: FlaskConical },
      { href: "/ofertas", label: "Ofertas", icon: Tag },
      { href: "/paginas", label: "Páginas de venta", icon: PanelsTopLeft },
      { href: "/campanas", label: "Campañas", icon: Megaphone },
      { href: "/contactos", label: "Contactos", icon: Users },
      { href: "/prospectos/tareas", label: "Seguimientos", icon: ListChecks },
      { href: "/conversaciones", label: "Conversaciones", icon: MessagesSquare },
      { href: "/gastos", label: "Gastos", icon: Receipt },
      { href: "/proveedores", label: "Proveedores", icon: Truck },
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
