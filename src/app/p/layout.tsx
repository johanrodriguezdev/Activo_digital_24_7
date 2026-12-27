import type { ReactNode } from "react";
import { figtree } from "../_fonts/figtree";

/** Define la fuente que usa el tema premium de las páginas de venta (`font-ui`). */
export default function Layout({ children }: { children: ReactNode }) {
  return <div className={figtree.variable}>{children}</div>;
}
