import { CheckboxField, SelectField, TextField } from "@/components/form";
import { toDateInput } from "@/lib/format";
import { optionsOf } from "@/lib/labels";

interface ExpenseDefaults {
  category?: string;
  description?: string;
  amount?: string;
  currency?: string;
  incurredAt?: Date;
  isEstimate?: boolean;
  productId?: string | null;
  campaignId?: string | null;
  dataOrigin?: string;
}

type Option = { id: string; name: string };

export function ExpenseFields({ products, campaigns, defaults = {}, orgCurrency }: { products: Option[]; campaigns: Option[]; defaults?: ExpenseDefaults; orgCurrency: string }) {
  return (
    <>
      <SelectField name="category" label="Categoría" defaultValue={defaults.category ?? null} placeholder="Elige…" options={optionsOf("expenseCategory")} />
      <TextField name="description" label="Descripción" defaultValue={defaults.description} maxLength={300} required />
      <TextField name="amount" label="Importe" inputMode="decimal" defaultValue={defaults.amount} required />
      <TextField name="currency" label="Moneda" defaultValue={defaults.currency} placeholder={orgCurrency} maxLength={3} />
      <TextField name="incurredAt" label="Fecha" type="date" defaultValue={defaults.incurredAt ? toDateInput(defaults.incurredAt) : undefined} hint="Vacío = hoy. Fechas futuras solo como estimación." />
      <SelectField name="productId" label="Producto (opcional)" defaultValue={defaults.productId ?? null} placeholder="General" options={products.map((p) => ({ value: p.id, label: p.name }))} />
      <SelectField name="campaignId" label="Campaña (opcional)" defaultValue={defaults.campaignId ?? null} placeholder="Ninguna" hint="La publicidad asignada a una campaña cuenta para su retorno." options={campaigns.map((c) => ({ value: c.id, label: c.name }))} />
      <input type="hidden" name="dataOrigin" value={defaults.dataOrigin ?? "REAL"} />
      <CheckboxField name="isEstimate" label="Es una estimación (aún no pagado)" defaultChecked={defaults.isEstimate} hint="Las estimaciones no se restan del beneficio real; se muestran aparte." />
    </>
  );
}
