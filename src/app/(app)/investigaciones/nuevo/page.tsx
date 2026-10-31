import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { listProducts } from "@/server/modules/products/service";
import { requireTenant } from "@/server/tenancy";
import { createResearchAction } from "../actions";
import { ResearchForm } from "../research-form";

export const metadata: Metadata = { title: "Nueva investigación" };

export default async function NewResearchPage() {
  const tenant = await requireTenant();
  const products = await listProducts(tenant);
  return (
    <>
      <PageHeader back={{ href: "/investigaciones", label: "Investigaciones" }} title="Nueva investigación" description="Después podrás añadir fuentes, hallazgos, competidores y experimentos." />
      <Card>
        <ResearchForm action={createResearchAction} products={products} submitLabel="Crear investigación" />
      </Card>
    </>
  );
}
