import type { SoleOwnerMode } from "@/server/modules/organizations/sole-owner";

/** Estado del modo en una línea: insignia + frase (03-diseno-ux §4.2). */
export function soleOwnerState(mode: Pick<SoleOwnerMode, "enabled" | "effective" | "memberCount">) {
  if (mode.effective) return { tone: "green" as const, badge: "Activo", text: "La regla del dueño aprueba en tu nombre lo que actives abajo.", short: "Activo" };
  if (!mode.enabled) return { tone: "gray" as const, badge: "Desactivado", text: "Todas las aprobaciones las decide una persona.", short: "Desactivado" };
  if (mode.memberCount > 1) {
    return { tone: "yellow" as const, badge: "Sin efecto", text: `Activado, pero la organización tiene ${mode.memberCount} miembros.`, short: `Activado, sin efecto (${mode.memberCount} miembros)` };
  }
  return { tone: "yellow" as const, badge: "Sin efecto", text: "Activado, pero tu rol no puede aprobar.", short: "Activado, sin efecto (el rol no puede aprobar)" };
}
