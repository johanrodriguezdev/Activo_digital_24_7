import type { Metadata } from "next";
import { FormActions, ActionForm, SubmitButton } from "@/components/form";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { param } from "@/server/pages";
import { assertCan } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { createLeadAction } from "../actions";
import { LeadFields } from "../lead-fields";
import { leadFormOptions } from "../options";

export const metadata: Metadata = { title: "Nuevo prospecto" };

export default async function NewLeadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  assertCan(tenant, "data:write");
  const params = await searchParams;
  const options = await leadFormOptions(tenant, { withContacts: true });
  if (options.contacts.length === 0) {
    return (
      <>
        <PageHeader back={{ href: "/prospectos", label: "Prospectos" }} title="Nuevo prospecto" />
        <EmptyState title="Primero crea un contacto" description="Cada prospecto pertenece a un contacto." action={<LinkButton href="/contactos/nuevo">Crear contacto</LinkButton>} />
      </>
    );
  }
  return (
    <>
      <PageHeader back={{ href: "/prospectos", label: "Prospectos" }} title="Nuevo prospecto" />
      <Card>
        <ActionForm action={createLeadAction} className="flex flex-col gap-6">
          <LeadFields {...options} contactId={param(params, "contacto")} />
          <FormActions hint="Los campos con * son obligatorios."><SubmitButton>Crear prospecto</SubmitButton></FormActions>
        </ActionForm>
      </Card>
    </>
  );
}
