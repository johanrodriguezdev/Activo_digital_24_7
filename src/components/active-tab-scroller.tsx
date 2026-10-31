"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Envoltorio de un `TabNav`: en móvil las pestañas se desplazan en horizontal, así que al cambiar de
 * pestaña deja visible la activa (mismo patrón que `AdminTabs`).
 */
export function ActiveTabScroller({ activeKey, children }: { activeKey: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activeKey]);
  return <div ref={ref}>{children}</div>;
}
