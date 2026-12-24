"use client";

import clsx from "clsx";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { buttonClass, ICON_STROKE } from "./ui";

/**
 * Copia un texto al portapapeles y confirma durante unos segundos. El resultado se anuncia en una región
 * de estado aparte (el nombre del botón no cambia mientras tiene el foco para el lector de pantalla).
 */
export function CopyButton({ text, label = "Copiar", copiedMessage = "Copiado al portapapeles", className }: { text: string; label?: string; copiedMessage?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("error");
    }
    setTimeout(() => setState("idle"), 2500);
  }
  const Icon = state === "done" ? Check : Copy;
  return (
    <>
      <button type="button" onClick={copy} className={buttonClass("secondary", className, "sm")}>
        <Icon className={clsx("h-3.5 w-3.5", state === "done" && "text-emerald-600")} strokeWidth={ICON_STROKE} aria-hidden />
        {state === "done" ? "Copiado" : state === "error" ? "No se pudo copiar" : label}
      </button>
      <span role="status" className="sr-only">
        {state === "done" ? copiedMessage : state === "error" ? "No se pudo copiar. Selecciona el texto y cópialo a mano." : ""}
      </span>
    </>
  );
}
