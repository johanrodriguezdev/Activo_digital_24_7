"use client";

import { Moon, Sun } from "lucide-react";
import { THEME_COOKIE } from "./theme";

/**
 * Cambia entre tema claro y oscuro. Sin elección guardada, la app sigue al sistema; el primer clic
 * fija lo contrario de lo que se ve y lo guarda en una cookie para que el servidor lo pinte ya.
 * El icono lo decide el CSS (.theme-icon-*), así no depende de la hidratación.
 */
export function ThemeToggle() {
  const toggle = () => {
    const root = document.querySelector<HTMLElement>(".app-theme");
    const current = root?.dataset.theme ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = current === "dark" ? "light" : "dark";
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.querySelectorAll<HTMLElement>(".app-theme").forEach((el) => (el.dataset.theme = next));
  };
  return (
    <button
      type="button"
      onClick={toggle}
      title="Cambiar entre tema claro y oscuro"
      className="flex h-10 w-10 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
    >
      <Moon className="theme-icon-moon h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
      <Sun className="theme-icon-sun h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
      <span className="sr-only">Cambiar entre tema claro y oscuro</span>
    </button>
  );
}

