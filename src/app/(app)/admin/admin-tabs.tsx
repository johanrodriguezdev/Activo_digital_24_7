"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { TabNav } from "@/components/ui";

const SECTIONS = [
  { href: "/admin", label: "General" },
  { href: "/admin/miembros", label: "Miembros" },
  { href: "/admin/modelos", label: "Modelos de IA" },
  { href: "/admin/precios", label: "Tarifas de IA" },
  { href: "/admin/integraciones", label: "Integraciones" },
  { href: "/admin/auditoria", label: "Auditoría" },
];

/** Pestañas de Administración. Cada subpágina aplica su propia comprobación de permisos. */
export function AdminTabs() {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const items = SECTIONS.map((s) => ({
    ...s,
    current: s.href === "/admin" ? pathname === "/admin" : pathname === s.href || pathname.startsWith(`${s.href}/`),
  }));

  // En móvil las pestañas se desplazan en horizontal: deja visible la activa.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [pathname]);

  return (
    <div ref={ref}>
      <TabNav label="Administración" items={items} />
    </div>
  );
}
