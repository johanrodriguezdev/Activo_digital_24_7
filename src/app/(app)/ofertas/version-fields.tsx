import { FormSection, TextAreaField, TextField } from "@/components/form";

interface VersionDefaults {
  valueProposition?: string;
  customerSegment?: string;
  price?: { toString(): string };
  currency?: string;
  bundleDescription?: string | null;
  addOns?: string | null;
  purchaseConditions?: string | null;
  guarantee?: string | null;
}

/** Campos de una versión de oferta (compartidos entre crear oferta y crear versión). */
export function OfferVersionFields({ defaults, defaultCurrency }: { defaults?: VersionDefaults; defaultCurrency: string }) {
  return (
    <>
      <FormSection title="Propuesta y precio" description="Qué promete la oferta, a quién va dirigida y cuánto cuesta.">
        <TextAreaField name="valueProposition" label="Propuesta de valor" defaultValue={defaults?.valueProposition} rows={4} required className="sm:col-span-2" />
        <TextAreaField name="customerSegment" label="Segmento de cliente" defaultValue={defaults?.customerSegment} required className="sm:col-span-2" />
        <TextField name="price" label="Precio" inputMode="decimal" defaultValue={defaults?.price?.toString()} required />
        <TextField name="currency" label="Moneda" maxLength={3} defaultValue={defaults?.currency ?? defaultCurrency} required />
      </FormSection>
      <FormSection title="Contenido y condiciones" description="Solo lo que realmente se entrega y se cumple. Los agentes no pueden inventar bonos ni garantías.">
        <TextAreaField name="bundleDescription" label="Qué incluye" defaultValue={defaults?.bundleDescription} />
        <TextAreaField name="addOns" label="Complementos o bonos" defaultValue={defaults?.addOns} hint="Uno por línea. Solo lo que realmente se entrega." />
        <TextAreaField name="purchaseConditions" label="Condiciones de compra" defaultValue={defaults?.purchaseConditions} className="sm:col-span-2" />
        <TextAreaField
          name="guarantee"
          label="Garantía"
          defaultValue={defaults?.guarantee}
          className="sm:col-span-2"
          hint="Déjala vacía si no ofreces garantía. Es un compromiso legal: los agentes no pueden añadirla ni inventarla."
        />
      </FormSection>
    </>
  );
}
