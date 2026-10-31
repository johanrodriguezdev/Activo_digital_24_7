import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SectionType } from "@/generated/prisma/enums";
import { SalesPageView, type ViewSection } from "@/components/sales-page-view";
import { EMPTY_CONTENT, type SectionContent } from "@/server/modules/sales-pages/content";
import { readDesign } from "@/server/modules/sales-pages/design";

const section = (type: SectionType, content: Partial<SectionContent> = {}): ViewSection => ({
  id: `s-${type}`,
  type,
  content: { ...EMPTY_CONTENT, ...content },
});

const offer = { price: "180000", currency: "COP", terms: "Acceso por un año.", guarantee: "Devolución en 7 días.", bonuses: ["Guía de molienda"] };

function render(sections: ViewSection[], extra: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(SalesPageView, { title: "Curso", offer, sections, design: readDesign({ theme: "oscuro" }), ...extra }));
}

describe("vista de la página de venta", () => {
  it("renderiza todos los tipos de sección sin interpretar HTML", () => {
    const html = render([
      section("HERO", { title: "<script>alert(1)</script>", body: "Cuerpo", ctaLabel: "Comprar", ctaUrl: "https://example.com/pago" }),
      section("BENEFITS", { title: "Beneficios", items: ["Uno", "Dos"] }),
      section("STEPS", { title: "Pasos", items: ["Primero", "Segundo"] }),
      section("FAQ", { title: "Preguntas", items: ["¿Dura? | Diez lecciones."] }),
      section("PRICING", { title: "Precio" }),
      section("GUARANTEE", { title: "Garantía" }),
      section("BONUSES", { title: "Bonos" }),
      section("TERMS", { title: "Condiciones" }),
      section("IMAGE", { mediaUrl: "https://cdn.example.com/foto.jpg", title: "Foto" }),
      section("VIDEO", { mediaUrl: "https://youtu.be/dQw4w9WgXcQ" }),
      section("LEAD_FORM", { title: "Regístrate", ctaLabel: "Enviar" }),
      section("CTA", { title: "Ahora", ctaLabel: "Ir", ctaUrl: "javascript:alert(1)" }),
    ], { privacyPolicyUrl: "https://example.com/privacidad" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(html).toContain("Devolución en 7 días.");
    expect(html).toContain("Guía de molienda");
    expect(html).toContain("Diez lecciones.");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it("no inserta iframes ni imágenes de orígenes no permitidos", () => {
    const html = render([
      section("HERO", { title: "Hola" }),
      section("IMAGE", { mediaUrl: "http://inseguro.example/x.jpg" }),
      section("VIDEO", { mediaUrl: "https://evil.example/embed/1" }),
    ]);
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("inseguro.example");
  });

  it("usa el resolvedor de enlaces y el formulario real cuando se proporcionan", () => {
    const html = render(
      [section("CTA", { title: "Sigue", ctaLabel: "Siguiente", ctaUrl: "#siguiente" }), section("LEAD_FORM", { title: "Datos" })],
      { resolveLink: (s: ViewSection) => `/p/org/pag/ir/${s.id}`, renderLeadForm: () => createElement("form", { id: "real" }) },
    );
    expect(html).toContain('href="/p/org/pag/ir/s-CTA"');
    expect(html).toContain('id="real"');
  });

  it("la portada muestra el precio y los datos de la oferta solo si la página tiene sección de precio", () => {
    const hero = section("HERO", { title: "Molinillo", ctaLabel: "Comprar", ctaUrl: "https://example.com/pago" });
    const withPricing = render([hero, section("PRICING", { title: "Precio", ctaLabel: "Pagar", ctaUrl: "https://example.com/pago" })]);
    expect(withPricing.match(/180\.000/g)?.length).toBeGreaterThanOrEqual(2);
    expect(withPricing).toContain("Con garantía");
    expect(withPricing).toContain("Incluye 1 bono");
    const withoutPricing = render([hero]);
    expect(withoutPricing).not.toMatch(/180\.000/);
    expect(withoutPricing).not.toContain("Con garantía");
    // Sin garantía ni bonos en la oferta, no se anuncian.
    const bare = render([hero, section("PRICING", { title: "Precio" })], { offer: { price: "1000", currency: "COP" } });
    expect(bare).not.toContain("Con garantía");
    expect(bare).not.toContain("bono");
  });

  it("la barra fija de compra solo aparece si se pide y hay un botón de precio válido", () => {
    const pricing = section("PRICING", { title: "Precio", ctaLabel: "Lo quiero", ctaUrl: "https://example.com/pago" });
    expect(render([pricing], { stickyCta: true })).toContain("sticky bottom-0");
    expect(render([pricing])).not.toContain("sticky bottom-0");
    expect(render([section("PRICING", { title: "Precio", ctaLabel: "Lo quiero", ctaUrl: "javascript:alert(1)" })], { stickyCta: true })).not.toContain("sticky bottom-0");
  });

  it("una imagen sin dirección válida no deja una franja vacía y los elementos «Título: texto» van en negrita", () => {
    const html = render([section("IMAGE", { mediaUrl: "http://inseguro.example/x.jpg" }), section("BENEFITS", { title: "Beneficios", items: ["Ahorra tiempo: muele en 10 segundos", "Sin cables"] })]);
    expect(html.match(/<section/g)?.length).toBe(1);
    expect(html).toContain("<strong");
    expect(html).toContain("Ahorra tiempo:");
    expect(html).toContain("Sin cables");
  });
});
