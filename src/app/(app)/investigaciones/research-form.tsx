import { ActionForm, FormSection, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import type { ActionState } from "@/lib/action-state";
import { optionsOf } from "@/lib/labels";
import type { ResearchDetail } from "@/server/modules/research/service";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function ResearchForm({ action, research, products, submitLabel }: {
  action: Action; research?: ResearchDetail; products: { id: string; name: string }[]; submitLabel: string;
}) {
  return (
    <ActionForm action={action} className="flex flex-col gap-6">
      <FormSection title="Qué investigas" description="El mercado y, si existe, el producto al que se refiere.">
        <TextField name="title" label="Título" defaultValue={research?.title} required className="sm:col-span-2" />
        <TextField name="niche" label="Nicho o mercado" defaultValue={research?.niche} required />
        <SelectField name="status" label="Estado" options={optionsOf("researchStatus")} defaultValue={research?.status ?? "DRAFT"} />
        <SelectField
          name="productId"
          label="Producto relacionado"
          options={products.map((p) => ({ value: p.id, label: p.name }))}
          placeholder="Ninguno"
          defaultValue={research?.productId ?? ""}
          className="sm:col-span-2"
        />
      </FormSection>
      <FormSection title="Cliente y problema" description="A quién quieres ayudar, qué le duele y qué usa hoy.">
        <TextAreaField name="customerProfile" label="Perfil del cliente" defaultValue={research?.customerProfile} required className="sm:col-span-2" />
        <TextAreaField name="problems" label="Problemas o necesidades" defaultValue={research?.problems} rows={4} />
        <TextAreaField name="existingSolutions" label="Soluciones existentes" defaultValue={research?.existingSolutions} rows={4} />
      </FormSection>
      <FormSection title="Validación" description="Hipótesis y riesgos: nada se da por cierto hasta probarlo.">
        <TextAreaField name="demandHypothesis" label="Hipótesis de demanda" defaultValue={research?.demandHypothesis} hint="Es una hipótesis hasta que un experimento la valide." />
        <TextAreaField name="risks" label="Riesgos" defaultValue={research?.risks} />
        <TextAreaField name="validationRecommendation" label="Recomendación de validación" defaultValue={research?.validationRecommendation} className="sm:col-span-2" />
      </FormSection>
      <div className="flex justify-end border-t border-slate-100 pt-4"><SubmitButton>{submitLabel}</SubmitButton></div>
    </ActionForm>
  );
}
