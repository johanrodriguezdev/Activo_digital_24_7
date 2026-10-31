import localFont from "next/font/local";

// Inter variable (subconjunto latino, pesos 100–900, licencia SIL OFL 1.1 en OFL.txt).
// Se sirve desde el propio dominio: sin red al compilar y compatible con `font-src 'self'`.
// Se aplica solo en los layouts de (app) y (auth); la página pública conserva su fuente.
export const inter = localFont({
  src: "./inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
  adjustFontFallback: "Arial",
});
