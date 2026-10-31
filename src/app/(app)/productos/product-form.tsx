import Link from "next/link";
import { ActionForm, FormActions, FormSection, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { LinkButton } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";
import { optionsOf } from "@/lib/labels";
import type { ProductDetail } from "@/server/modules/products/service";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function ProductForm({ action, product, suppliers, defaultCurrency, submitLabel, cancelHref }: {
  action: Action;
  product?: ProductDetail;
  suppliers: { id: string; name: string }[];
  defaultCurrency: string;
  submitLabel: string;
  /** Si existe, muestra «Cancelar» con enlace a esta ruta. */
  cancelHref?: string;
}) {
  const features = product?.features.filter((f) => f.kind === "FEATURE").map((f) => f.text).join("\n");
  const benefits = product?.features.filter((f) => f.kind === "BENEFIT").map((f) => f.text).join("\n");
  return (
    <ActionForm action={action} className="flex flex-col gap-6">
      <FormSection id="basicos" title="Datos básicos" description="Cómo se llama, qué es y para quién.">
        <TextField name="name" label="Nombre" defaultValue={product?.name} required maxLength={160} className="sm:col-span-2" />
        <SelectField name="type" label="Tipo" options={optionsOf("productType")} defaultValue={product?.type ?? "DIGITAL"} required />
        <SelectField name="status" label="Estado" options={optionsOf("productStatus")} defaultValue={product?.status ?? "DRAFT"} />
        <TextField name="categoryName" label="Categoría" defaultValue={product?.category?.name} hint="Se crea si no existe." />
        <TextField name="sku" label="SKU / referencia" defaultValue={product?.sku} />
        <TextAreaField name="description" label="Descripción" defaultValue={product?.description} rows={4} className="sm:col-span-2" />
        <TextAreaField name="targetAudience" label="Público objetivo" defaultValue={product?.targetAudience} className="sm:col-span-2" />
      </FormSection>

      <FormSection id="precio" title="Precio y costes" description="Datos tuyos por unidad vendida. El sistema no estima los que falten." columns={3}>
        <TextField name="currency" label="Moneda" defaultValue={product?.currency ?? defaultCurrency} maxLength={3} required hint="Código ISO (COP, USD…)." />
        <TextField name="price" label="Precio de venta" inputMode="decimal" defaultValue={product?.price.toString()} required />
        <TextField name="unitCost" label="Coste unitario" inputMode="decimal" defaultValue={product?.unitCost.toString()} hint="Producción, compra o entrega." />
        <TextField name="shippingCost" label="Coste de envío" inputMode="decimal" defaultValue={product?.shippingCost.toString()} hint="Solo productos físicos." />
        <TextField
          name="otherUnitCosts"
          label="Otros costes por unidad"
          inputMode="decimal"
          defaultValue={product?.otherUnitCosts.toString()}
          hint="Empaque, licencias… La comisión de pasarela va en su propio campo."
        />
        <TextField
          name="paymentFeePct"
          label="Comisión de pasarela (%)"
          inputMode="decimal"
          defaultValue={product?.paymentFeePct?.toString()}
          hint="Lo que cobra tu pasarela de pago por venta, según tu contrato. Vacío = desconocido."
        />
        <TextField
          name="adCostPerSale"
          label="Publicidad por venta"
          inputMode="decimal"
          defaultValue={product?.adCostPerSale?.toString()}
          hint="Lo que te cuesta en anuncios cada venta, según tus datos. Vacío = desconocido; 0 si no haces publicidad."
        />
      </FormSection>

      <FormSection id="proveedor" title="Proveedor y abastecimiento" description="De dónde sale el producto. Útil en dropshipping y bajo pedido." columns={3}>
        <SelectField name="sourcing" label="Origen" options={optionsOf("productSourcing")} placeholder="Sin indicar" defaultValue={product?.sourcing} />
        <SelectField
          name="supplierId"
          label="Proveedor"
          options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
          placeholder="Sin proveedor"
          defaultValue={product?.supplierId}
          hint={<Link href="/proveedores" className="font-medium text-brand-700 hover:underline">Gestionar proveedores</Link>}
        />
        <TextField name="newSupplierName" label="o crea uno nuevo" maxLength={120} hint="Solo si no está en la lista. Se crea al guardar." />
        <TextField name="supplierSku" label="SKU del proveedor" maxLength={64} defaultValue={product?.supplierSku} />
        <TextField name="leadTimeMinDays" label="Plazo mín. (días)" inputMode="numeric" defaultValue={product?.leadTimeMinDays} />
        <TextField name="leadTimeMaxDays" label="Plazo máx. (días)" inputMode="numeric" defaultValue={product?.leadTimeMaxDays} />
        <TextField
          name="shipsFromCountry"
          label="País de envío"
          maxLength={2}
          autoComplete="off"
          className="[&_input]:uppercase"
          defaultValue={product?.shipsFromCountry}
          hint="Código de 2 letras (ISO 3166), por ejemplo CN o CO."
        />
      </FormSection>

      <FormSection id="inventario" title="Inventario" description="Para productos físicos. El aviso de stock bajo solo aparece si indicas un umbral." columns={3}>
        <SelectField name="availability" label="Disponibilidad" options={optionsOf("availability")} defaultValue={product?.availability ?? "AVAILABLE"} />
        <TextField name="stockQuantity" label="Stock (unidades)" inputMode="numeric" defaultValue={product?.stockQuantity} hint="Solo productos físicos." />
        <TextField
          name="lowStockThreshold"
          label="Aviso de stock bajo"
          inputMode="numeric"
          defaultValue={product?.lowStockThreshold}
          hint="Avisa cuando queden estas unidades o menos. Vacío = sin aviso."
        />
      </FormSection>

      <FormSection id="digital" title="Digital" description="Solo para productos digitales." columns={3}>
        <TextField name="version" label="Versión" defaultValue={product?.version} />
        <TextAreaField name="licenseTerms" label="Condiciones de licencia / acceso" defaultValue={product?.licenseTerms} className="sm:col-span-2" />
      </FormSection>

      <FormSection title="Características y beneficios" description="Los agentes los usan para redactar. Solo hechos verificables.">
        <TextAreaField name="features" label="Características" defaultValue={features} rows={5} hint="Una por línea. Solo hechos verificables del producto." />
        <TextAreaField name="benefits" label="Beneficios" defaultValue={benefits} rows={5} hint="Una por línea." />
      </FormSection>

      <FormActions hint="Los campos con * son obligatorios.">
        {cancelHref ? <LinkButton href={cancelHref} variant="secondary">Cancelar</LinkButton> : null}
        <SubmitButton>{submitLabel}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
