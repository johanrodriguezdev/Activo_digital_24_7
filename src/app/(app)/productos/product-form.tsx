import type { ActionState } from "@/lib/action-state";
import type { ProductDetail } from "@/server/modules/products/service";
import { ProductFormView, type ProductFormValues } from "./product-form-view";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** Convierte el producto en valores simples y muestra el formulario (de cliente). */
export function ProductForm({ product, ...props }: {
  action: Action;
  product?: ProductDetail;
  suppliers: { id: string; name: string }[];
  defaultCurrency: string;
  submitLabel: string;
  /** Si existe, muestra «Cancelar» con enlace a esta ruta. */
  cancelHref?: string;
}) {
  return <ProductFormView {...props} product={product ? toFormValues(product) : undefined} />;
}

function toFormValues(product: ProductDetail): ProductFormValues {
  const lines = (kind: "FEATURE" | "BENEFIT") => product.features.filter((f) => f.kind === kind).map((f) => f.text).join("\n");
  return {
    name: product.name,
    type: product.type,
    status: product.status,
    categoryName: product.category?.name ?? null,
    sku: product.sku,
    description: product.description,
    targetAudience: product.targetAudience,
    currency: product.currency,
    price: product.price.toString(),
    unitCost: product.unitCost.toString(),
    shippingCost: product.shippingCost.toString(),
    otherUnitCosts: product.otherUnitCosts.toString(),
    paymentFeePct: product.paymentFeePct?.toString() ?? null,
    adCostPerSale: product.adCostPerSale?.toString() ?? null,
    sourcing: product.sourcing,
    supplierId: product.supplierId,
    supplierSku: product.supplierSku,
    leadTimeMinDays: product.leadTimeMinDays,
    leadTimeMaxDays: product.leadTimeMaxDays,
    shipsFromCountry: product.shipsFromCountry,
    cashOnDelivery: product.cashOnDelivery,
    availability: product.availability,
    stockQuantity: product.stockQuantity,
    lowStockThreshold: product.lowStockThreshold,
    version: product.version,
    licenseTerms: product.licenseTerms,
    features: lines("FEATURE"),
    benefits: lines("BENEFIT"),
  };
}
