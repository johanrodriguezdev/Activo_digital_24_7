"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { requireTenant } from "@/server/tenancy";
import { addProductImageUrl, deleteProductImage, setPrimaryImage, updateImageAlt } from "@/server/modules/products/images";
import {
  addSupplierLink,
  addVariant,
  createProduct,
  deleteSupplierLink,
  deleteVariant,
  duplicateProduct,
  markSupplierCostChecked,
  setProductStatus,
  updateProduct,
  updateVariant,
} from "@/server/modules/products/service";

export async function createProductAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createProduct(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/productos/${createdId}`);
  return state;
}

export async function updateProductAction(productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await updateProduct(tenant, productId, formToObject(formData));
    revalidatePath(`/productos/${productId}`);
    revalidatePath("/productos");
    return "Producto actualizado.";
  });
  if (state?.ok) redirect(`/productos/${productId}`);
  return state;
}

/** Duplica el producto (S-7) y abre la ficha de la copia. */
export async function duplicateProductAction(productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let copyId: string | undefined;
  const state = await runAction(formData, async () => {
    copyId = (await duplicateProduct(tenant, productId)).id;
    revalidatePath("/productos");
  });
  if (state?.ok && copyId) redirect(`/productos/${copyId}`);
  return state;
}

export async function setProductStatusAction(productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setProductStatus(tenant, productId, formData.get("status"));
    revalidatePath(`/productos/${productId}`);
    return "Estado actualizado.";
  });
}

export async function addVariantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const variant = await addVariant(tenant, formToObject(formData));
    revalidatePath(`/productos/${variant.productId}`);
    return "Variante añadida.";
  });
}

export async function deleteVariantAction(variantId: string, productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteVariant(tenant, variantId);
    revalidatePath(`/productos/${productId}`);
    return "Variante eliminada.";
  });
}

export async function updateVariantAction(productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await updateVariant(tenant, formToObject(formData));
    revalidatePath(`/productos/${productId}`);
    return "Variante actualizada.";
  });
  // Tras guardar se vuelve a la tabla sin la fila en edición.
  if (state?.ok) redirect(`/productos/${productId}?pestana=variantes`);
  return state;
}

export async function markSupplierCostCheckedAction(productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await markSupplierCostChecked(tenant, productId);
    revalidatePath(`/productos/${productId}`);
    return "Coste del proveedor marcado como comprobado hoy.";
  });
}

export async function addSupplierLinkAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const link = await addSupplierLink(tenant, formToObject(formData));
    revalidatePath(`/productos/${link.productId}`);
    return "Enlace añadido.";
  });
}

export async function deleteSupplierLinkAction(linkId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const link = await deleteSupplierLink(tenant, linkId);
    revalidatePath(`/productos/${link.productId}`);
    return "Enlace eliminado.";
  });
}

/** La imagen principal se ve en el listado: se revalidan ficha y listado. */
function revalidateImages(productId: string) {
  revalidatePath(`/productos/${productId}`);
  revalidatePath("/productos");
}

export async function addProductImageUrlAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const asset = await addProductImageUrl(tenant, formToObject(formData));
    revalidateImages(asset.productId);
    return "Imagen añadida.";
  });
}

export async function setPrimaryImageAction(assetId: string, productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setPrimaryImage(tenant, assetId);
    revalidateImages(productId);
    return "Imagen principal actualizada.";
  });
}

export async function updateImageAltAction(assetId: string, productId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateImageAlt(tenant, { assetId, altText: formData.get("altText") });
    revalidateImages(productId);
    return "Texto alternativo guardado.";
  });
}

export async function deleteProductImageAction(assetId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const asset = await deleteProductImage(tenant, assetId);
    revalidateImages(asset.productId);
    return "Imagen eliminada.";
  });
}
