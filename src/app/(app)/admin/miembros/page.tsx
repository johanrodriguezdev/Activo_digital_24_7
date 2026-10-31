import type { Metadata } from "next";
import { Settings, UserPlus } from "lucide-react";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, Notice, PageHeader, Table, Td, Th } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listMembers } from "@/server/modules/organizations/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { addMemberAction, changeRoleAction, removeMemberAction } from "../actions";
import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Miembros" };

export default async function MembersPage() {
  const tenant = await requireTenant();
  const members = await listMembers(tenant);
  const manage = can(tenant, "members:manage");
  const roles = optionsOf("role");

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Miembros" description="Personas con acceso a esta organización y su rol. Solo los propietarios pueden gestionarlos." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Table>
            <thead><tr><Th>Persona</Th><Th hideBelow="sm">Rol</Th><Th hideBelow="md">Desde</Th>{manage ? <Th><span className="sr-only">Acciones</span></Th> : null}</tr></thead>
            <tbody>
              {members.map((m) => {
                const isMe = m.user.id === tenant.userId;
                return (
                  <tr key={m.id}>
                    <Td className="sm:min-w-56">
                      <p className="font-medium text-slate-900">
                        {m.user.name || m.user.email}
                        {isMe ? <span className="ml-1.5 text-xs font-normal text-slate-500">(tú)</span> : null}
                      </p>
                      <span className="mt-0.5 block text-xs/5 [overflow-wrap:anywhere] text-slate-500">{m.user.email}</span>
                      <span className="mt-1 flex sm:hidden"><Badge tone={m.role === "OWNER" ? "blue" : "gray"}>{label("role", m.role)}</Badge></span>
                    </Td>
                    <Td hideBelow="sm"><Badge tone={m.role === "OWNER" ? "blue" : "gray"}>{label("role", m.role)}</Badge></Td>
                    <Td hideBelow="md" className="text-xs/5 whitespace-nowrap text-slate-600 tabular-nums">{formatDate(m.createdAt)}</Td>
                    {manage ? (
                      <Td>
                        <div className="flex flex-wrap items-center justify-end gap-2 lg:flex-nowrap">
                          <ActionForm action={changeRoleAction.bind(null, m.id)} className="flex items-center gap-1.5" confirmMessage="¿Cambiar el rol de este miembro?">
                            <select name="role" defaultValue={m.role} aria-label={`Rol de ${m.user.name || m.user.email}`} className="field-control h-8 w-36 py-0 text-sm">
                              {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                            </select>
                            <SubmitButton variant="secondary" size="sm">Cambiar</SubmitButton>
                          </ActionForm>
                          <ActionForm action={removeMemberAction.bind(null, m.id)} confirmMessage="¿Retirar a esta persona de la organización? Perderá el acceso.">
                            <SubmitButton variant="ghost" size="sm" destructive>Retirar</SubmitButton>
                          </ActionForm>
                        </div>
                      </Td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
        {manage ? (
          <Card icon={UserPlus} title="Añadir miembro" description="La persona debe haberse registrado antes. No se envían invitaciones por email.">
            <ActionForm action={addMemberAction} className="flex flex-col gap-3">
              <TextField name="email" label="Email" type="email" maxLength={200} required />
              <SelectField name="role" label="Rol" defaultValue="MEMBER" options={roles} />
              <div className="flex justify-end"><SubmitButton>Añadir miembro</SubmitButton></div>
            </ActionForm>
          </Card>
        ) : (
          <Notice>Solo los propietarios pueden añadir, cambiar o retirar miembros.</Notice>
        )}
      </div>
    </>
  );
}
