import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { SIDEBAR_COOKIE } from "@/components/shell/nav";
import { Sidebar } from "@/components/shell/sidebar";
import { parseTheme, THEME_COOKIE } from "@/components/shell/theme";
import { TopbarActions } from "@/components/shell/topbar";
import { cx } from "@/components/ui";
import { label } from "@/lib/labels";
import { onboardingSteps } from "@/server/modules/dashboard/service";
import { listNotifications } from "@/server/modules/notifications/service";
import { listMembershipsForUser } from "@/server/modules/organizations/service";
import { getSoleOwnerMode } from "@/server/modules/organizations/sole-owner";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { signOutAction } from "../(auth)/actions";
import { switchOrganizationAction } from "./cuenta/actions";
import { figtree } from "../_fonts/figtree";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const tenant = await requireTenant();
  const [memberships, cookieStore, steps, notifications, soleOwner] = await Promise.all([
    listMembershipsForUser(tenant.userId),
    cookies(),
    onboardingSteps(tenant),
    listNotifications(tenant),
    getSoleOwnerMode(tenant),
  ]);
  const next = steps.find((s) => !s.done);
  // Indicador de texto del modo dueño único (solo si se aplica ahora): «Propietario · Dueño único».
  const roleLabel = soleOwner.effective ? `${label("role", tenant.role)} · Dueño único` : label("role", tenant.role);
  const actions = (
    <TopbarActions
      user={{ name: tenant.user.name, email: tenant.user.email }}
      organizationName={tenant.organization.name}
      roleLabel={roleLabel}
      canWrite={can(tenant, "data:write")}
      canManageSettings={can(tenant, "settings:manage")}
      notifications={{ total: notifications.total, items: notifications.items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, detail: n.detail, href: n.href, when: n.when, urgent: n.urgent })) }}
      signOutAction={signOutAction}
    />
  );
  return (
    <div data-theme={parseTheme(cookieStore.get(THEME_COOKIE)?.value)} className={cx(figtree.variable, "app-theme font-ui min-h-screen lg:flex")}>
      <Sidebar
        organization={{ id: tenant.organization.id, name: tenant.organization.name }}
        roleLabel={roleLabel}
        organizations={memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, roleLabel: label("role", m.role) }))}
        progress={{ done: steps.filter((s) => s.done).length, total: steps.length, next: next ? { label: next.label, href: next.href } : null }}
        initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "1"}
        switchOrganizationAction={switchOrganizationAction}
        mobileActions={actions}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 hidden h-14 shrink-0 items-center justify-end border-b border-line bg-app/85 px-8 backdrop-blur lg:flex">
          {actions}
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
