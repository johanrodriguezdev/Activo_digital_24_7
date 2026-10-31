import localFont from "next/font/local";

// Figtree variable (subconjunto latino, pesos 300–900, licencia SIL OFL 1.1 en OFL-figtree.txt).
// Sustituye a Inter como fuente de la interfaz: cercana y legible, con cifras tabulares (tnum)
// para importes. Se sirve desde el propio dominio, sin red al compilar y compatible con `font-src 'self'`.
// Se aplica solo en los layouts de (app) y (auth); la página pública conserva su fuente.
export const figtree = localFont({
  src: "./figtree-latin-wght-normal.woff2",
  weight: "300 900",
  style: "normal",
  display: "swap",
  variable: "--font-figtree",
  adjustFontFallback: "Arial",
});
