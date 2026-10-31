import type { ReactNode } from "react";

// Las pestañas de Administración ya no van aquí: cada página las pinta dentro de su PageHeader
// (<AdminTabs />), debajo del título, para que el orden visual coincida con el del foco.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
