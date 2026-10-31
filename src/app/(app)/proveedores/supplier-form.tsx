import { ActionForm, FormActions, FormSection, SubmitButton, TextAreaField, TextField } from "@/components/form";
import type { ActionState } from "@/lib/action-state";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export interface SupplierFormValues {
  name: string;
  website: string | null;
  contactInfo: string | null;
  country: string | null;
  defaultLeadTimeMinDays: number | null;
  defaultLeadTimeMaxDays: number | null;
  notes: string | null;
}

/** Formulario de alta y edición de proveedor. `compact` lo apila en una columna (tarjeta lateral de la ficha). */
export function SupplierForm({ action, supplier, submitLabel, compact = false }: {
  action: Action; supplier?: SupplierFormValues; submitLabel: string; compact?: boolean;
}) {
  const columns = compact ? 1 : 2;
  return (
    <ActionForm action={action} className="flex flex-col gap-6">
      <FormSection title="Datos" columns={columns}>
        <TextField name="name" label="Nombre" defaultValue={supplier?.name} required maxLength={120} className={compact ? undefined : "sm:col-span-2"} />
        <TextField name="website" label="Web" type="url" inputMode="url" defaultValue={supplier?.website} placeholder="https://" hint="Solo enlaces http o https." />
        <TextField
          name="country"
          label="País"
          maxLength={2}
          autoComplete="off"
          className="[&_input]:uppercase"
          defaultValue={supplier?.country}
          hint="Código de 2 letras (ISO 3166), por ejemplo CN o CO."
        />
      </FormSection>
      <FormSection title="Contacto y plazos" columns={columns}>
        <TextAreaField name="contactInfo" label="Contacto" defaultValue={supplier?.contactInfo} className={compact ? undefined : "sm:col-span-2"} hint="Persona, correo o teléfono. Solo para tu equipo." />
        <TextField name="defaultLeadTimeMinDays" label="Plazo habitual mín. (días)" inputMode="numeric" defaultValue={supplier?.defaultLeadTimeMinDays} />
        <TextField name="defaultLeadTimeMaxDays" label="Plazo habitual máx. (días)" inputMode="numeric" defaultValue={supplier?.defaultLeadTimeMaxDays} />
      </FormSection>
      <FormSection title="Notas" columns={1}>
        <TextAreaField name="notes" label="Notas" defaultValue={supplier?.notes} rows={4} />
      </FormSection>
      <FormActions hint="Los campos con * son obligatorios.">
        <SubmitButton>{submitLabel}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
