"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { buttonClass, ICON_STROKE } from "./ui";

/** Copia un texto al portapapeles y confirma durante unos segundos. */
export function CopyButton({ text, label = "Copiar" }: { text: string; label?: string }) {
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
    <button type="button" onClick={copy} className={buttonClass("secondary", undefined, "sm")} aria-live="polite">
      <Icon className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} aria-hidden />
      {state === "done" ? "Copiado" : state === "error" ? "No se pudo copiar" : label}
    </button>
  );
}
