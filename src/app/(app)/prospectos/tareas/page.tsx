import type { Metadata } from "next";
import { ListChecks } from "lucide-react";
import { Card, PageHeader, SegmentedNav, TabNav } from "@/components/ui";
import { listTasks } from "@/server/modules/crm/leads";
import { listMembers } from "@/server/modules/organizations/service";
import { param } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { TaskList } from "../../contactos/crm-components";

export const metadata: Metadata = { title: "Tareas de seguimiento" };

const TABS = [
  { status: "OPEN", label: "Abiertas" },
  { status: "DONE", label: "Hechas" },
  { status: "CANCELLED", label: "Canceladas" },
];

export default async function FollowupTasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const status = param(params, "status") ?? "OPEN";
  const mine = param(params, "mine") === "1";
  const [tasks, members] = await Promise.all([
    listTasks(tenant, { status, assigneeId: mine ? tenant.userId : undefined }),
    listMembers(tenant),
  ]);
  const memberOptions = members.map((m) => ({ value: m.user.id, label: m.user.name || m.user.email }));
  const query = (s: string, m: boolean) => `/prospectos/tareas?status=${s}${m ? "&mine=1" : ""}`;

  return (
    <>
      <PageHeader back={{ href: "/prospectos", label: "Prospectos" }} icon={ListChecks} title="Tareas de seguimiento" description="Tareas comerciales de contactos y prospectos, incluidas las sugeridas por IA. Ninguna se ejecuta automáticamente." />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <TabNav label="Estado de las tareas" items={TABS.map((t) => ({ href: query(t.status, mine), label: t.label, current: status === t.status }))} />
        </div>
        <SegmentedNav
          label="Responsable"
          items={[
            { href: query(status, false), label: "Todas", current: !mine },
            { href: query(status, true), label: "Solo mías", current: mine },
          ]}
        />
      </div>
      <Card>
        <TaskList tasks={tasks} returnPath="/prospectos/tareas" canWrite={can(tenant, "data:write")} showLinks members={memberOptions} />
      </Card>
    </>
  );
}
