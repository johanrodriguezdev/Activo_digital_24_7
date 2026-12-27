import type { Metadata } from "next";
import { Building2, Settings } from "lucide-react";
import { ActionForm, CheckboxField, FormActions, FormSection, SubmitButton, TextField } from "@/components/form";
import { Card, DescriptionList, Notice, PageHeader } from "@/components/ui";
import { formatNumber, formatUsd } from "@/lib/format";
import { getAiStatus } from "@/server/modules/agents/service";
import { getOrganization, getSoleOwnerSettings } from "@/server/modules/organizations/service";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { AiStatusCard } from "../agentes/ai-status";
import { updateSettingsAction } from "./actions";
import { AdminTabs } from "./admin-tabs";
import { SoleOwnerCard } from "./sole-owner-card";

export const metadata: Metadata = { title: "Administración" };

export default async function AdminPage() {
  const tenant = await requireTenant();
  const [org, aiStatus, soleOwner] = await Promise.all([getOrganization(tenant), getAiStatus(tenant), getSoleOwnerSettings(tenant)]);
  const manage = can(tenant, "settings:manage");

  return (
    <>
      <PageHeader tabs={<AdminTabs />} icon={Settings} title="Administración" description="Configuración de la organización, límites de IA, políticas de publicación y modo dueño único." />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card title="Organización y límites" icon={Building2}>
          {manage ? (
            <ActionForm action={updateSettingsAction} className="flex flex-col gap-6">
              <FormSection title="Organización" description="Nombre, moneda por defecto y zona horaria de los informes.">
                <TextField name="name" label="Nombre" defaultValue={org.name} maxLength={80} required className="sm:col-span-2" />
                <TextField name="currency" label="Moneda (ISO)" defaultValue={org.currency} maxLength={3} required />
                <TextField name="timezone" label="Zona horaria" defaultValue={org.timezone} hint="p. ej. America/Bogota" required />
              </FormSection>
              <FormSection title="Límites de IA" description="Topes de gasto y de uso de los agentes de IA.">
                <TextField name="aiMonthlyBudgetUsd" label="Presupuesto mensual de IA (USD)" type="number" step="0.01" min={0} defaultValue={org.aiMonthlyBudgetUsd.toString()} />
                <TextField name="aiMaxCostPerRunUsd" label="Coste máximo por ejecución (USD)" type="number" step="0.001" min={0} defaultValue={org.aiMaxCostPerRunUsd.toString()} />
                <TextField name="aiRunsPerUserPerHour" label="Ejecuciones por persona y hora" type="number" min={0} defaultValue={org.aiRunsPerUserPerHour} />
                <TextField name="aiAlertThresholdPct" label="Alerta al consumir (%)" type="number" min={1} max={100} defaultValue={org.aiAlertThresholdPct} />
              </FormSection>
              <FormSection title="Publicación" description="Controles antes de que algo sea público." columns={1}>
                <CheckboxField
                  name="requireApprovalToPublish"
                  label="Exigir aprobación para publicar"
                  hint="Las páginas de venta y otros contenidos públicos necesitan la aprobación explícita de una persona."
                  defaultChecked={org.requireApprovalToPublish}
                />
                <TextField
                  name="privacyPolicyUrl"
                  label="URL de la política de privacidad"
                  placeholder="https://tu-dominio.com/privacidad"
                  defaultValue={org.privacyPolicyUrl}
                  hint="Si tienes una política propia, revisada por quien corresponda, se enlaza en todos los formularios."
                />
                <TextField name="privacyContactEmail" type="email" label="Correo para temas de datos personales" defaultValue={org.privacyContactEmail} maxLength={320} hint="Sin URL propia, la app publica una política básica con este correo. Será público." />
                <TextField name="privacyContactAddress" label="Domicilio del negocio (opcional)" defaultValue={org.privacyContactAddress} maxLength={300} />
              </FormSection>
              <FormActions><SubmitButton>Guardar configuración</SubmitButton></FormActions>
            </ActionForm>
          ) : (
            <>
              <div className="mb-3"><Notice>Solo propietarios y administradores pueden cambiar esta configuración.</Notice></div>
              <DescriptionList items={[
                { term: "Nombre", value: org.name },
                { term: "Moneda", value: org.currency },
                { term: "Zona horaria", value: org.timezone },
                { term: "Presupuesto mensual de IA", value: formatUsd(org.aiMonthlyBudgetUsd, 2) },
                { term: "Coste máximo por ejecución", value: formatUsd(org.aiMaxCostPerRunUsd, 3) },
                { term: "Ejecuciones por persona y hora", value: formatNumber(org.aiRunsPerUserPerHour) },
                { term: "Aprobación para publicar", value: org.requireApprovalToPublish ? "Sí" : "No" },
                { term: "Política de privacidad", value: org.privacyPolicyUrl ?? (org.privacyContactEmail ? "Política básica de la aplicación" : "Sin configurar") },
              ]} />
            </>
          )}
        </Card>
        <SoleOwnerCard settings={soleOwner} manage={manage} />
        <AiStatusCard status={aiStatus} />
      </div>
    </>
  );
}
