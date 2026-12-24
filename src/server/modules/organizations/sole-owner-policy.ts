import type { MemberRole } from "@/generated/prisma/enums";
import { dec, type Decimal, type DecimalInput } from "@/lib/money";
import { roleHas, type RiskAction } from "@/server/permissions";

// Política del modo dueño único (regla sole-owner:v1). Archivo puro: sin BD ni `server-only`, para
// probarlo sin base de datos. Decide código determinista, nunca la salida de un modelo.

export type SoleOwnerSwitchKey = "offers" | "publish" | "send" | "spend";

export interface SoleOwnerSwitches {
  autoApproveOffers: boolean;
  autoPublish: boolean;
  autoSend: boolean;
  autoSpend: boolean;
  /** Tope mensual de gasto automático en COP. `null` = sin tope = sin gasto automático. */
  spendCapCop: Decimal | null;
}

/** Tabla de interruptores (01-especificacion §4.3). Lo que no está aquí nunca se aprueba solo. */
const SWITCH_BY_ACTION: Partial<Record<RiskAction, SoleOwnerSwitchKey>> = {
  "offer.approve": "offers",
  "price.changePublished": "offers",
  "content.draft": "offers",
  "content.publish": "publish",
  "offer.publish": "publish",
  "followup.send": "send",
  "ads.spend": "spend",
};

export function switchForAction(action: RiskAction): SoleOwnerSwitchKey | null {
  return SWITCH_BY_ACTION[action] ?? null;
}

function switchOn(switches: SoleOwnerSwitches, key: SoleOwnerSwitchKey): boolean {
  switch (key) {
    case "offers": return switches.autoApproveOffers;
    case "publish": return switches.autoPublish;
    case "send": return switches.autoSend;
    case "spend": return switches.autoSpend;
  }
}

export type AutoSkipReason =
  | "MODE_DISABLED" | "NOT_SOLE_OWNER" | "ROLE_CANNOT_DECIDE" | "NOT_COVERED" | "SWITCH_OFF"
  | "NO_CONSENT" | "CURRENCY_NOT_COP" | "AMOUNT_MISSING" | "NO_CAP" | "CAP_EXCEEDED" | "SPEND_UNKNOWN" | "NO_HANDLER";

export type AutoApprovalVerdict =
  | { autoApprove: true; switch: SoleOwnerSwitchKey }
  | { autoApprove: false; switch: SoleOwnerSwitchKey | null; reason: AutoSkipReason };

export interface SoleOwnerPolicyInput {
  enabled: boolean;
  soleOwner: boolean;
  ownerRole: MemberRole | null;
  switches: SoleOwnerSwitches;
}

export interface AutoApprovalRequest {
  action: RiskAction;
  amount?: DecimalInput;
  currency?: string | null;
  consentRecorded?: boolean;
  /** Gasto automático del mes en COP; `null` = desconocido (nunca se aprueba gasto a ciegas). */
  spentThisMonthCop: Decimal | null;
}

/**
 * ¿Aprueba la regla del dueño esta solicitud? Orden: modo → miembro único → rol → acción cubierta →
 * interruptor → condición adicional (consentimiento o tope de gasto en COP, con `Decimal`).
 */
export function evaluateAutoApproval(mode: SoleOwnerPolicyInput, req: AutoApprovalRequest): AutoApprovalVerdict {
  const key = switchForAction(req.action);
  const skip = (reason: AutoSkipReason): AutoApprovalVerdict => ({ autoApprove: false, switch: key, reason });
  if (!mode.enabled) return skip("MODE_DISABLED");
  if (!mode.soleOwner) return skip("NOT_SOLE_OWNER");
  if (!mode.ownerRole || !roleHas(mode.ownerRole, "approvals:decide")) return skip("ROLE_CANNOT_DECIDE");
  if (!key) return skip("NOT_COVERED");
  if (!switchOn(mode.switches, key)) return skip("SWITCH_OFF");
  if (key === "send" && req.consentRecorded !== true) return skip("NO_CONSENT");
  if (key === "spend") {
    if (req.currency !== "COP") return skip("CURRENCY_NOT_COP");
    if (req.amount === null || req.amount === undefined || req.amount === "") return skip("AMOUNT_MISSING");
    const amount = dec(req.amount);
    if (!amount.isFinite() || amount.lte(0)) return skip("AMOUNT_MISSING");
    if (mode.switches.spendCapCop === null) return skip("NO_CAP");
    if (req.spentThisMonthCop === null) return skip("SPEND_UNKNOWN");
    if (req.spentThisMonthCop.plus(amount).gt(mode.switches.spendCapCop)) return skip("CAP_EXCEEDED");
  }
  return { autoApprove: true, switch: key };
}
