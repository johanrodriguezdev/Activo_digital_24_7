"use client";

import clsx from "clsx";
import { Box, Boxes, Download, FileText, Flag, Handshake, ListChecks, Truck, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionForm, CheckboxField, RadioCardsField, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/form";
import { ICON_STROKE, LinkButton } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";
import { formatMoney, formatPercent } from "@/lib/format";
import { optionsOf } from "@/lib/labels";
import { profitability, unitEconomics } from "@/server/modules/products/calculations";
import { FieldGroup, ProductSection, SectionIndex } from "./form-sections";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type ProductType = "DIGITAL" | "PHYSICAL" | "SERVICE";

/** Valores iniciales del formulario en datos simples (los `Decimal` no pasan a un componente de cliente). */
export interface ProductFormValues {
  name: string; type: ProductType; status: string; categoryName: string | null; sku: string | null;
  description: string | null; targetAudience: string | null; currency: string;
  price: string; unitCost: string; shippingCost: string; otherUnitCosts: string;
  paymentFeePct: string | null; adCostPerSale: string | null;
  sourcing: string | null; supplierId: string | null; supplierSku: string | null;
  leadTimeMinDays: number | null; leadTimeMaxDays: number | null; shipsFromCountry: string | null; cashOnDelivery: boolean;
  availability: string; stockQuantity: number | null; lowStockThreshold: number | null;
  version: string | null; licenseTerms: string | null; features: string; benefits: string;
}

const TYPE_OPTIONS: { value: ProductType; icon: LucideIcon; title: string; description: string }[] = [
  { value: "PHYSICAL", icon: Box, title: "Físico", description: "Se envía: stock, envío y proveedor." },
  { value: "DIGITAL", icon: Download, title: "Digital", description: "Curso, guía, plantilla o software." },
  { value: "SERVICE", icon: Handshake, title: "Servicio", description: "Asesoría, sesión o trabajo a medida." },
];

/** Secciones visibles según el tipo, en el orden del formulario (para el índice lateral). */
function sectionsFor(type: ProductType) {
  return [
    { id: "basicos", label: "Datos básicos" },
    { id: "precio", label: "Precio y márgenes" },
    ...(type === "DIGITAL" ? [{ id: "digital", label: "Entrega digital" }] : []),
    ...(type === "PHYSICAL" ? [{ id: "proveedor", label: "Proveedor y envío" }, { id: "inventario", label: "Inventario" }] : []),
    ...(type === "SERVICE" ? [{ id: "proveedor", label: "Proveedor" }] : []),
    { id: "caracteristicas", label: "Características y beneficios" },
    { id: "estado", label: "Estado" },
  ];
}

export function ProductFormView({ action, product, suppliers, defaultCurrency, submitLabel, cancelHref }: {
  action: Action;
  product?: ProductFormValues;
  suppliers: { id: string; name: string }[];
  defaultCurrency: string;
  submitLabel: string;
  /** Si existe, muestra «Cancelar» con enlace a esta ruta. */
  cancelHref?: string;
}) {
  const features = product?.features;
  const benefits = product?.benefits;
  // Al crear, los dos primeros bloques llevan número de paso; al editar, los títulos de siempre.
  const guided = !product;
  const cancel = cancelHref ? <LinkButton href={cancelHref} variant="secondary">Cancelar</LinkButton> : null;
  const requiredHint = <p className="text-xs/5 text-slate-500">Los campos con * son obligatorios.</p>;

  return (
    <ActionForm action={action}>
      <ProductFields fallbackType={product?.type ?? "DIGITAL"} fallbackCurrency={product?.currency ?? defaultCurrency}>
        {(type, preview) => (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="flex min-w-0 flex-col gap-5">
              <ProductSection
                id="basicos"
                icon={FileText}
                title={guided ? "1. Qué vendes" : "Datos básicos"}
                description={guided ? "El tipo decide qué datos te pedimos después." : "Qué es, cómo se llama y para quién."}
              >
                <RadioCardsField
                  name="type"
                  legend="Tipo de producto"
                  defaultValue={product?.type ?? "DIGITAL"}
                  gridClassName="sm:grid-cols-3"
                  options={TYPE_OPTIONS.map(({ value, icon: Icon, title, description }) => ({
                    value,
                    title: (
                      <span className="flex items-center gap-1.5">
                        <Icon className="h-4 w-4 text-slate-500" strokeWidth={ICON_STROKE} aria-hidden />
                        {title}
                      </span>
                    ),
                    description,
                  }))}
                />
                <FieldGroup>
                  <TextField name="name" label="Nombre" defaultValue={product?.name} required maxLength={160} className="sm:col-span-2" placeholder="Ej.: Lámpara de luna 3D" />
                  <TextAreaField
                    name="description"
                    label="Descripción"
                    defaultValue={product?.description}
                    rows={4}
                    className="sm:col-span-2"
                    hint="Qué es y qué incluye. Los agentes la usan para redactar tu oferta y tu página de venta."
                  />
                  <TextAreaField name="targetAudience" label="Público objetivo" defaultValue={product?.targetAudience} className="sm:col-span-2" hint="Para quién es. Ej.: padres que buscan un regalo para niños de 4 a 10 años." />
                </FieldGroup>
                <FieldGroup label="Organización">
                  <TextField name="categoryName" label="Categoría" defaultValue={product?.categoryName} hint="Se crea si no existe." />
                  <TextField name="sku" label="SKU / referencia" defaultValue={product?.sku} />
                </FieldGroup>
              </ProductSection>

              <ProductSection
                id="precio"
                icon={Wallet}
                title={guided ? "2. Precio y márgenes" : "Precio y márgenes"}
                description="Datos tuyos por unidad vendida. El sistema no estima los que falten."
                footer={preview}
              >
                <FieldGroup columns={3}>
                  <TextField name="price" label="Precio de venta" inputMode="decimal" defaultValue={product?.price} required />
                  <TextField name="currency" label="Moneda" defaultValue={product?.currency ?? defaultCurrency} maxLength={3} required hint="Código ISO (COP, USD…)." className="[&_input]:uppercase" />
                </FieldGroup>
                <FieldGroup label="Costes por unidad" columns={3}>
                  <TextField name="unitCost" label="Coste unitario" inputMode="decimal" defaultValue={product?.unitCost} hint="Producción, compra o entrega." />
                  <TextField
                    name="shippingCost"
                    label="Coste de envío"
                    inputMode="decimal"
                    defaultValue={product?.shippingCost}
                    hint="Lo que pagas tú por enviar cada unidad."
                    className={type === "PHYSICAL" ? undefined : "hidden"}
                  />
                  <TextField
                    name="otherUnitCosts"
                    label="Otros costes por unidad"
                    inputMode="decimal"
                    defaultValue={product?.otherUnitCosts}
                    hint="Empaque, licencias… La comisión de pasarela va en su propio campo."
                  />
                </FieldGroup>
                <FieldGroup label="Comisión y publicidad">
                  <TextField
                    name="paymentFeePct"
                    label="Comisión de pasarela (%)"
                    inputMode="decimal"
                    defaultValue={product?.paymentFeePct}
                    hint="Lo que cobra tu pasarela de pago por venta, según tu contrato. Vacío = desconocido."
                  />
                  <TextField
                    name="adCostPerSale"
                    label="Publicidad por venta"
                    inputMode="decimal"
                    defaultValue={product?.adCostPerSale}
                    hint="Lo que te cuesta en anuncios cada venta, según tus datos. Vacío = desconocido; 0 si no haces publicidad."
                  />
                </FieldGroup>
              </ProductSection>

              {guided ? (
                <div className="flex flex-col gap-1 px-1 pt-2 sm:flex-row sm:items-baseline sm:gap-3">
                  <p className="text-sm/5 font-semibold text-slate-900">3. Detalles opcionales</p>
                  <p className="text-[13px]/5 text-slate-500">Puedes crear el producto ya y completarlos después desde su ficha.</p>
                </div>
              ) : null}

              <ProductSection id="digital" icon={Download} title="Entrega digital" description="Versión y condiciones de acceso o licencia." hidden={type !== "DIGITAL"}>
                <FieldGroup columns={3}>
                  <TextField name="version" label="Versión" defaultValue={product?.version} />
                  <TextAreaField name="licenseTerms" label="Condiciones de licencia / acceso" defaultValue={product?.licenseTerms} className="sm:col-span-2" />
                </FieldGroup>
              </ProductSection>

              <ProductSection
                id="proveedor"
                icon={Truck}
                title={type === "PHYSICAL" ? "Proveedor y envío" : "Proveedor"}
                description="De dónde sale el producto. Útil en dropshipping y bajo pedido."
                hidden={type === "DIGITAL"}
              >
                <FieldGroup columns={3}>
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
                </FieldGroup>
                <FieldGroup label="Plazo y origen del envío" columns={3}>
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
                </FieldGroup>
                {/* Oculto sin desmontar fuera de Físico (como shippingCost): el servicio guarda false en otros tipos. */}
                <div className={type === "PHYSICAL" ? undefined : "hidden"}>
                  <FieldGroup label="Cobro">
                    <div className="py-2.5 sm:col-span-2 sm:py-0">
                      <CheckboxField
                        name="cashOnDelivery"
                        label="Pago contra entrega"
                        defaultChecked={product?.cashOnDelivery ?? false}
                        hint="Marca esta casilla si cobras al entregar. La secuencia de seguimiento empezará con una confirmación del pedido por WhatsApp."
                      />
                    </div>
                  </FieldGroup>
                </div>
              </ProductSection>

              <ProductSection id="inventario" icon={Boxes} title="Inventario" description="El aviso de stock bajo solo aparece si indicas un umbral." hidden={type !== "PHYSICAL"}>
                <FieldGroup columns={3}>
                  <SelectField name="availability" label="Disponibilidad" options={optionsOf("availability")} defaultValue={product?.availability ?? "AVAILABLE"} />
                  <TextField name="stockQuantity" label="Stock (unidades)" inputMode="numeric" defaultValue={product?.stockQuantity} />
                  <TextField
                    name="lowStockThreshold"
                    label="Aviso de stock bajo"
                    inputMode="numeric"
                    defaultValue={product?.lowStockThreshold}
                    hint="Avisa cuando queden estas unidades o menos. Vacío = sin aviso."
                  />
                </FieldGroup>
              </ProductSection>

              <ProductSection id="caracteristicas" icon={ListChecks} title="Características y beneficios" description="Los agentes los usan para redactar. Solo hechos verificables.">
                <FieldGroup>
                  <TextAreaField name="features" label="Características" defaultValue={features} rows={5} hint="Una por línea. Solo hechos verificables del producto." />
                  <TextAreaField name="benefits" label="Beneficios" defaultValue={benefits} rows={5} hint="Una por línea." />
                </FieldGroup>
              </ProductSection>

              <ProductSection id="estado" icon={Flag} title="Estado" description="Déjalo en borrador hasta tener precio y fotos.">
                <FieldGroup>
                  <SelectField name="status" label="Estado del producto" options={optionsOf("productStatus")} defaultValue={product?.status ?? "DRAFT"} />
                </FieldGroup>
              </ProductSection>

              {/* Móvil y tableta: barra opaca fija al pie del formulario; no tapa el último bloque porque va después. */}
              <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t border-line bg-white px-4 py-3 shadow-[0_-4px_16px_rgb(0_55_112/0.06)] sm:-mx-6 sm:flex-row sm:items-center sm:justify-end sm:gap-3 sm:px-6 lg:hidden">
                <div className="hidden sm:mr-auto sm:block">{requiredHint}</div>
                <div className="flex gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
                  {cancel}
                  <SubmitButton>{submitLabel}</SubmitButton>
                </div>
              </div>
            </div>

            {/* Escritorio: índice y acciones en una columna lateral fija; nada queda encima de los campos. */}
            <aside className="hidden lg:sticky lg:top-20 lg:flex lg:flex-col lg:gap-6 lg:self-start">
              <SectionIndex items={sectionsFor(type)} />
              <div className="surface flex flex-col gap-2 p-4">
                <SubmitButton className="w-full">{submitLabel}</SubmitButton>
                {cancelHref ? <LinkButton href={cancelHref} variant="secondary" className="w-full">Cancelar</LinkButton> : null}
                <div className="pt-1">{requiredHint}</div>
              </div>
            </aside>
          </div>
        )}
      </ProductFields>
    </ActionForm>
  );
}

// ---------------------------------------------------------------------------
// Estado derivado de los campos: tipo elegido y vista previa del margen.

type Snapshot = { type: ProductType; currency: string; values: Record<string, string> };

const AMOUNT_FIELDS = ["price", "unitCost", "shippingCost", "otherUnitCosts", "paymentFeePct", "adCostPerSale"] as const;

function readSnapshot(root: HTMLElement, fallback: Snapshot): Snapshot {
  const form = root.closest("form");
  if (!form) return fallback;
  const data = new FormData(form);
  const type = data.get("type");
  const values: Record<string, string> = {};
  for (const name of AMOUNT_FIELDS) values[name] = String(data.get(name) ?? "");
  return {
    type: type === "DIGITAL" || type === "PHYSICAL" || type === "SERVICE" ? type : fallback.type,
    currency: String(data.get("currency") ?? "").trim().toUpperCase(),
    values,
  };
}

/**
 * Lee los campos del formulario al escribir (sin controlarlos: el formulario conserva sus valores tras
 * un error de validación) y pasa a los hijos el tipo elegido y el resumen del margen.
 */
function ProductFields({ fallbackType, fallbackCurrency, children }: {
  fallbackType: ProductType;
  fallbackCurrency: string;
  children: (type: ProductType, preview: ReactNode) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>({ type: fallbackType, currency: fallbackCurrency, values: {} });
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const update = () => setSnapshot((prev) => readSnapshot(root, prev));
    // Tras un error, los campos vuelven con los valores enviados: se leen al montar.
    const frame = requestAnimationFrame(update);
    root.addEventListener("input", update);
    root.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("input", update);
      root.removeEventListener("change", update);
    };
  }, []);
  const effectiveType = snapshot.type;
  return (
    <div ref={ref} className="contents">
      {children(effectiveType, <MarginPreview snapshot={snapshot} type={effectiveType} />)}
    </div>
  );
}

/** Igual que la validación del servidor: «49.900» no es válido; «49900» o «19,99» sí. */
function parseAmount(raw: string | undefined): { value: string | null; invalid: boolean } {
  const text = (raw ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!text) return { value: null, invalid: false };
  return /^\d{1,12}(\.\d{1,2})?$/.test(text) ? { value: text, invalid: false } : { value: null, invalid: true };
}

/** Banda al pie de «Precio y márgenes»: lo que queda por venta con los datos escritos. */
function MarginPreview({ snapshot, type }: { snapshot: Snapshot; type: ProductType }) {
  const parsed = Object.fromEntries(AMOUNT_FIELDS.map((name) => [name, parseAmount(snapshot.values[name])])) as Record<(typeof AMOUNT_FIELDS)[number], ReturnType<typeof parseAmount>>;
  // El envío solo cuenta en productos físicos (el campo se oculta en los demás).
  const shipping = type === "PHYSICAL" ? parsed.shippingCost.value : null;
  const invalid = AMOUNT_FIELDS.some((name) => parsed[name].invalid && (name !== "shippingCost" || type === "PHYSICAL"));
  const currency = /^[A-Z]{3}$/.test(snapshot.currency) ? snapshot.currency : null;
  const money = (value: string) => (currency ? formatMoney(value, currency) : value);

  let body: ReactNode;
  if (invalid) {
    body = <p className="text-[13px]/5 text-slate-600">Revisa los importes: usa solo números, con hasta 2 decimales (ej. 49900 o 19,99).</p>;
  } else if (!parsed.price.value) {
    body = <p className="text-[13px]/5 text-slate-600">Escribe el precio y tus costes para ver cuánto te queda por cada venta.</p>;
  } else {
    const base = { price: parsed.price.value, unitCost: parsed.unitCost.value, shippingCost: shipping, otherUnitCosts: parsed.otherUnitCosts.value };
    const unit = unitEconomics(base);
    const after = profitability({ ...base, paymentFeePct: parsed.paymentFeePct.value, adCostPerSale: parsed.adCostPerSale.value });
    const missingLabels = after.missing.map((m) => (m === "paymentFeePct" ? "la comisión" : "la publicidad"));
    body = (
      <>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3 sm:divide-x sm:divide-slate-200/80 sm:[&>*]:pl-6 sm:[&>*:first-child]:pl-0">
          <PreviewStat label="Costes por unidad" value={money(unit.variableCost)} note={parsed.unitCost.value ? undefined : "Sin coste unitario: el margen sale sobreestimado."} />
          <PreviewStat
            label="Margen por unidad"
            value={money(unit.unitMargin)}
            note={unit.marginRatio === null ? undefined : `${formatPercent(unit.marginRatio)} del precio`}
            tone={unit.sellsAtLoss ? "loss" : "default"}
          />
          <PreviewStat
            label="Tras comisión y publicidad"
            value={after.marginAfterAds === null ? "Desconocido" : money(after.marginAfterAds)}
            note={
              after.marginAfterAds === null
                ? `Falta ${missingLabels.join(" y ")}.`
                : after.breakEvenPrice
                  ? `Precio mínimo sin pérdidas: ${money(after.breakEvenPrice)}`
                  : undefined
            }
            tone={after.marginAfterAds !== null && after.marginAfterAds.startsWith("-") ? "loss" : after.marginAfterAds === null ? "muted" : "default"}
          />
        </dl>
        {unit.sellsAtLoss ? <p className="mt-3 text-[13px]/5 font-medium text-red-700">Con estos datos vendes con pérdidas: el precio no cubre los costes por unidad.</p> : null}
      </>
    );
  }

  return (
    <div className="border-t border-line bg-slate-50/80 px-5 py-4 sm:px-6" aria-live="polite">
      <p className="mb-3 text-xs/5 font-medium text-slate-500">Lo que te queda por venta</p>
      {body}
    </div>
  );
}

function PreviewStat({ label, value, note, tone = "default" }: { label: string; value: string; note?: string; tone?: "default" | "loss" | "muted" }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs/5 text-slate-500">{label}</dt>
      <dd className={clsx("mt-0.5 text-lg/7 font-semibold tabular-nums", tone === "loss" ? "text-red-700" : tone === "muted" ? "text-slate-400" : "text-slate-900")}>{value}</dd>
      {note ? <dd className="text-xs/5 text-slate-500">{note}</dd> : null}
    </div>
  );
}
