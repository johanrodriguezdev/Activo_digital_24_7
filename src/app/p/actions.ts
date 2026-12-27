"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { formToObject } from "@/server/actions";
import { captureLead, type CaptureResult } from "@/server/modules/funnels/capture";
import { captureOrder } from "@/server/modules/funnels/order-capture";
import { getPublishedPage } from "@/server/modules/sales-pages/service";
import { readVisitor } from "./visitor";

export type LeadFormState = Extract<CaptureResult, { status: "error" }> | { status: "ok"; redirectTo: null } | null;

/** Envío de los formularios públicos (sin sesión): captación o pedido contra entrega, según la sección guardada. */
export async function submitLeadAction(_prev: LeadFormState, formData: FormData): Promise<LeadFormState> {
  const raw = formToObject(formData);
  const str = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");
  const page = await getPublishedPage(str("orgSlug"), str("pageSlug"));
  if (!page) return { status: "error", message: "Esta página ya no está disponible." };
  const visitor = await readVisitor({
    utm_source: str("utm_source"),
    utm_medium: str("utm_medium"),
    utm_campaign: str("utm_campaign"),
    prueba: str("prueba"),
  });
  let result: CaptureResult;
  try {
    const isOrder = page.sections.some((s) => s.id === str("sectionId") && s.content.orderForm);
    result = isOrder
      ? await captureOrder(page, str("sectionId"), raw, { ip: visitor.ip, test: visitor.test, utm: visitor.utm })
      : await captureLead(page, str("sectionId"), raw, { ip: visitor.ip, test: visitor.test, utm: visitor.utm, orgSlug: str("orgSlug") });
  } catch (error) {
    const errorId = randomUUID().slice(0, 8);
    console.error(`[lead-form-error ${errorId}]`, error);
    return { status: "error", message: `No pudimos registrar tus datos (ref. ${errorId}). Inténtalo de nuevo en unos minutos.` };
  }
  if (result.status === "ok" && result.redirectTo) redirect(result.redirectTo);
  return result.status === "ok" ? { status: "ok", redirectTo: null } : result;
}
