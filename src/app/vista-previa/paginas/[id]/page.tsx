import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SalesPageView } from "@/components/sales-page-view";
import { label } from "@/lib/labels";
import { NotFoundError } from "@/server/errors";
import { THEMES } from "@/server/modules/sales-pages/design";
import { funnelStepsOf, getSalesPage, pagePublishProblems } from "@/server/modules/sales-pages/service";
import { requireTenant } from "@/server/tenancy";

// Vista completa de una página (también en borrador), a pantalla completa y sin el menú de la app.
// Solo para miembros de la organización: no se indexa y los botones no cuentan clics ni registran contactos.

export const metadata: Metadata = { title: "Vista previa", robots: { index: false, follow: false } };

export default async function FullPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const page = await getSalesPage(tenant, id).catch((error) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const version = page.offer?.currentVersion ?? null;
  const offer = version
    ? { price: version.price.toString(), currency: version.currency, terms: version.purchaseConditions, guarantee: version.guarantee, bonuses: (version.addOns ?? "").split("\n").map((l) => l.trim()).filter(Boolean) }
    : null;
  const problems = pagePublishProblems(page).length;
  const theme = THEMES[page.design.theme];

  return (
    <main className={`min-h-screen ${theme.page}`}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-2 text-sm text-slate-700 backdrop-blur">
        <p>
          <span className="font-semibold text-slate-900">Vista previa</span> · {label("salesPageStatus", page.status)}
          {problems ? <span className="text-amber-700"> · {problems === 1 ? "1 punto pendiente para publicar" : `${problems} puntos pendientes para publicar`}</span> : null}
        </p>
        <Link href={`/paginas/${page.id}`} className="font-medium text-brand-700 hover:underline">Volver al editor</Link>
      </div>
      <SalesPageView
        title={page.title}
        offer={offer}
        design={page.design}
        kind={page.kind}
        brand={page.organization.name}
        funnelSteps={funnelStepsOf(page)}
        privacyPolicyUrl={page.organization.privacyPolicyUrl}
        sections={page.sections.filter((s) => s.enabled)}
        stickyCta
        productImageSrc={(assetId) => `/api/archivos/${encodeURIComponent(assetId)}`}
      />
    </main>
  );
}
