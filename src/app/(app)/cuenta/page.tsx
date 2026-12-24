import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, Check, Command, KeyRound, PanelLeftClose, UserRound } from "lucide-react";
import { ActionForm, FormActions, FormSection, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatDate, formatMoney, formatUsd } from "@/lib/format";
import { initials } from "@/lib/initials";
import { label } from "@/lib/labels";
import { getAccount } from "@/server/modules/account/service";
import { workspaceOverview } from "@/server/modules/dashboard/service";
import { getSoleOwnerSettings } from "@/server/modules/organizations/service";
import { soleOwnerState } from "../admin/sole-owner-state";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { changePasswordAction, switchOrganizationAction, updateProfileAction } from "./actions";

export const metadata: Metadata = { title: "Mi cuenta" };

export default async function AccountPage() {
  const tenant = await requireTenant();
  const [{ user, memberships }, overview, soleOwner] = await Promise.all([getAccount(tenant), workspaceOverview(tenant), getSoleOwnerSettings(tenant)]);
  const manage = can(tenant, "settings:manage");
  const s = overview.settings;

  return (
    <>
      <PageHeader title="Mi cuenta" description="Tus datos personales, la seguridad de tu acceso y tus organizaciones." />

      <section className="relative mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {/* Banda con las barras ascendentes del logotipo, en grande y en sordina. */}
        <div className="relative h-24 overflow-hidden border-b border-line bg-slate-100" aria-hidden>
          <div className="absolute right-6 bottom-0 flex items-end gap-2 sm:right-10">
            {[28, 40, 52, 64, 76].map((h, i) => (
              <span key={h} className={`w-5 rounded-t-md sm:w-7 ${i === 4 ? "bg-acento-500/25" : "bg-brand-500/15"}`} style={{ height: h }} />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="relative -mt-10 flex items-end gap-4">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-white text-2xl font-semibold text-brand-700 shadow-lg ring-4 ring-white">
              <span className="flex h-full w-full items-center justify-center rounded-2xl bg-brand-50">{initials(user.name)}</span>
            </span>
            <div className="pb-1">
              <p className="text-lg font-semibold text-slate-900">{user.name}</p>
              <p className="text-sm text-slate-500">{user.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone="purple">{label("role", tenant.role)}</Badge>
            <span>en {tenant.organization.name}</span>
            <span aria-hidden>·</span>
            <span>Cuenta creada el {formatDate(user.createdAt)}</span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex flex-col gap-6 xl:col-span-2">
          <Card icon={UserRound} title="Perfil">
            <ActionForm action={updateProfileAction} className="flex flex-col gap-6">
              <FormSection title="Datos personales" description="Tu nombre aparece en el menú, en las tareas asignadas y en el registro de auditoría.">
                <TextField name="name" label="Nombre" defaultValue={user.name} maxLength={80} autoComplete="name" required />
                <TextField name="email" label="Email" defaultValue={user.email} readOnly hint="Con él inicias sesión. Por ahora no se puede cambiar." />
              </FormSection>
              <FormActions><SubmitButton>Guardar perfil</SubmitButton></FormActions>
            </ActionForm>
          </Card>

          <Card icon={KeyRound} title="Seguridad">
            <ActionForm action={changePasswordAction} className="flex flex-col gap-6" confirmMessage="¿Cambiar la contraseña? Se cerrarán tus sesiones en otros dispositivos.">
              <FormSection title="Contraseña" description="Al cambiarla se cierran tus sesiones en otros dispositivos. Nunca se guarda en texto plano.">
                <TextField name="currentPassword" label="Contraseña actual" type="password" autoComplete="current-password" required className="sm:col-span-2" />
                <TextField name="newPassword" label="Contraseña nueva" type="password" autoComplete="new-password" minLength={10} hint="Mínimo 10 caracteres." required />
                <TextField name="confirmPassword" label="Repite la contraseña nueva" type="password" autoComplete="new-password" required />
              </FormSection>
              <FormActions><SubmitButton pendingText="Cambiando…">Cambiar contraseña</SubmitButton></FormActions>
            </ActionForm>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card icon={Building2} title="Tus organizaciones">
            <ul className="flex flex-col gap-2">
              {memberships.map((m) => {
                const active = m.organizationId === tenant.organizationId;
                return (
                  <li key={m.id} className={`flex items-center gap-3 rounded-xl border p-3 ${active ? "border-brand-200 bg-brand-50/60" : "border-slate-200"}`}>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-slate-50">{initials(m.organization.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">{m.organization.name}</span>
                      <span className="block text-xs text-slate-500">{label("role", m.role)}</span>
                    </span>
                    {active ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Check className="h-3.5 w-3.5" aria-hidden />Activa</span>
                    ) : (
                      <form action={switchOrganizationAction.bind(null, m.organizationId)}>
                        <button type="submit" className="btn btn-secondary btn-sm">Cambiar</button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card
            title="Configuración de la organización"
            actions={manage ? <Link href="/admin" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">Editar<ArrowRight className="h-3 w-3" aria-hidden /></Link> : null}
          >
            <dl className="divide-y divide-slate-100 text-sm">
              {[
                ["Moneda", s.currency],
                ["Zona horaria", s.timezone],
                ["Miembros", String(s.members)],
                ["Presupuesto de IA al mes", formatUsd(s.aiMonthlyBudgetUsd, 2)],
                ["Aprobación para publicar", s.requireApprovalToPublish ? "Exigida" : "No exigida"],
                ["Modo dueño único", soleOwnerState(soleOwner).short],
                ["Tope de gasto automático", soleOwner.switches.spendCapCop === null ? "Sin tope (sin gasto automático)" : formatMoney(soleOwner.switches.spendCapCop, "COP")],
                ["Política de privacidad", s.hasPrivacyPolicy ? "Indicada" : "Falta"],
              ].map(([term, value]) => (
                <div key={term} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <dt className="text-slate-500">{term}</dt>
                  <dd className={`text-right font-medium ${value === "Falta" ? "text-amber-700" : "text-slate-900"}`}>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card title="Atajos y preferencias">
            <ul className="flex flex-col gap-3 text-sm text-slate-600">
              <li className="flex items-start gap-3">
                <PanelLeftClose className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span>Contrae el menú lateral con el botón de su cabecera. Este navegador recordará tu elección.</span>
              </li>
              <li className="flex items-start gap-3">
                <Command className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span>
                  <kbd className="rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">Ctrl</kbd>{" "}
                  + <kbd className="rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">B</kbd>{" "}
                  contrae o expande el menú.
                </span>
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
