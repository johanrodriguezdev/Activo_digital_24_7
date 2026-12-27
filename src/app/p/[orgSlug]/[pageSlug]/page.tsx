import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { cache } from "react";
import { SalesPageView } from "@/components/sales-page-view";
import { EVENT, recordPublicEvent } from "@/server/modules/funnels/analytics";
import { MAX_UNITS } from "@/server/modules/funnels/order-capture";
import { ORDER_FORM_LINK } from "@/server/modules/sales-pages/content";
import { THEMES } from "@/server/modules/sales-pages/design";
import { getPublishedPage, NEXT_STEP_LINK, publicPagePath } from "@/server/modules/sales-pages/service";
import { LeadForm } from "../../lead-form";
import { OrderForm } from "../../order-form";
import { readVisitor } from "../../visitor";

// Página pública: sin sesión. Solo muestra páginas publicadas cuya oferta aprobada sigue siendo coherente.
const loadPage = cache(async (orgSlug: string, pageSlug: string) => {
  await connection(); // siempre en tiempo de petición: despublicar surte efecto inmediato
  return getPublishedPage(orgSlug, pageSlug);
});

type Props = {
  params: Promise<{ orgSlug: string; pageSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ orgSlug, pageSlug }, query] = await Promise.all([params, searchParams]);
  const page = await loadPage(orgSlug, pageSlug);
  if (!page) return { title: "Página no disponible" };
  const hero = page.sections.find((s) => s.type === "HERO")?.content;
  const title = page.seo.title ?? hero?.title ?? page.productName;
  const description = page.seo.description ?? hero?.body?.slice(0, 160) ?? undefined;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: publicPagePath(orgSlug, pageSlug) },
    // Las páginas de gracias y las visitas de prueba no se indexan.
    robots: page.kind === "THANK_YOU" || query.prueba === "1" ? { index: false, follow: false } : undefined,
    openGraph: { title, description, siteName: page.organizationName, type: "website", ...(page.seo.image ? { images: [page.seo.image] } : {}) },
  };
}

export default async function PublicSalesPage({ params, searchParams }: Props) {
  const [{ orgSlug, pageSlug }, query] = await Promise.all([params, searchParams]);
  const page = await loadPage(orgSlug, pageSlug);
  if (!page) notFound();
  const visitor = await readVisitor(query);
  if (visitor.track) {
    after(() => recordPublicEvent({ organizationId: page.organizationId, salesPageId: page.id, funnelId: page.funnelId, type: EVENT.view, origin: visitor.test ? "TEST" : "REAL", utm: visitor.utm, ip: visitor.ip }));
  }
  const theme = THEMES[page.design.theme];
  const hidden: Record<string, string> = {};
  if (visitor.utm.utmSource) hidden.utm_source = visitor.utm.utmSource;
  if (visitor.utm.utmMedium) hidden.utm_medium = visitor.utm.utmMedium;
  if (visitor.utm.utmCampaign) hidden.utm_campaign = visitor.utm.utmCampaign;
  if (visitor.test) hidden.prueba = "1";
  const basePath = publicPagePath(orgSlug, pageSlug);

  return (
    <main className={`min-h-screen ${theme.page}`}>
      {visitor.test ? (
        <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Modo prueba: las visitas y los registros se guardan como datos de prueba.</p>
      ) : null}
      <SalesPageView
        title={page.title}
        offer={page.offer}
        sections={page.sections}
        design={page.design}
        kind={page.kind}
        brand={page.organizationName}
        funnelSteps={page.funnelSteps}
        // Sin paso siguiente publicado, el botón «siguiente» (y el «No, gracias») no se muestra: nunca vuelve a esta página.
        resolveLink={(section) => {
          if (section.content.ctaUrl === ORDER_FORM_LINK) return ORDER_FORM_LINK; // baja en la misma página, sin recargarla
          return section.content.ctaUrl === NEXT_STEP_LINK && !page.nextStepPath ? null : `${basePath}/ir/${section.id}${visitor.carry}`;
        }}
        stickyCta
        productImageSrc={(assetId) => `${basePath}/imagen/${encodeURIComponent(assetId)}`}
        renderLeadForm={(section, style) => {
          const common = {
            orgSlug, pageSlug, sectionId: section.id, ctaLabel: section.content.ctaLabel ?? "Enviar", organizationName: page.organizationName,
            privacyPolicyUrl: page.privacyPolicyUrl, hidden, inputClass: style.input, mutedClass: style.muted,
          };
          if (section.content.orderForm) return page.offer ? <OrderForm {...common} price={page.offer.price} currency={page.offer.currency} maxUnits={MAX_UNITS} /> : null;
          return <LeadForm {...common} askPhone={section.content.askPhone} marketingOptIn={section.content.marketingOptIn} />;
        }}
      />
      <footer className={`border-t border-current/10 px-4 py-6 text-center text-xs ${theme.muted}`}>
        {page.organizationName}
        {page.privacyPolicyUrl ? (
          <>
            {" · "}
            <a href={page.privacyPolicyUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">Política de privacidad</a>
          </>
        ) : null}
      </footer>
    </main>
  );
}
