import type { Metadata } from "next";
import { FormActions, ActionForm, SubmitButton } from "@/components/form";
import { Card, Notice, PageHeader } from "@/components/ui";
import { listMembers } from "@/server/modules/organizations/service";
import { assertCan } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createContactAction } from "../actions";
import { ContactFields } from "../crm-components";

export const metadata: Metadata = { title: "Nuevo contacto" };

export default async function NewContactPage() {
  const tenant = await requireTenant();
  assertCan(tenant, "data:write");
  const members = (await listMembers(tenant)).map((m) => ({ value: m.user.id, label: m.user.name || m.user.email }));
  return (
    <>
      <PageHeader back={{ href: "/contactos", label: "Contactos" }} title="Nuevo contacto" />
      <div className="mb-4">
        <Notice>Registra solo datos que la persona te haya facilitado. Los consentimientos se registran después, en la ficha del contacto, indicando cómo se obtuvieron.</Notice>
      </div>
      <Card>
        <ActionForm action={createContactAction} className="flex flex-col gap-6">
          <ContactFields members={members} />
          <FormActions hint="Los campos con * son obligatorios."><SubmitButton>Crear contacto</SubmitButton></FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
