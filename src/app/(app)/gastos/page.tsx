import type { Metadata } from "next";
import { Plus, Receipt } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, Card, EmptyState, LinkButton, Notice, PageHeader, ResultCount, Table, TableLink, Td, Th } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { label, optionsOf } from "@/lib/labels";
import { listExpenses } from "@/server/modules/finance/expenses";
import { listCampaignOptions } from "@/server/modules/campaigns/service";
import { listProductOptions } from "@/server/modules/products/service";
import { param, periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { PeriodInputs } from "../pedidos/components";
import { createExpenseAction } from "./actions";
import { ExpenseFields } from "./expense-fields";

export const metadata: Metadata = { title: "Gastos" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await requireTenant();
  const params = await searchParams;
  const period = await periodFromParams(tenant, params);
  const filters = { category: param(params, "category"), origin: param(params, "origin"), from: period.from, to: period.to };
  const canWrite = can(tenant, "data:write");
  const [expenses, products, campaigns] = await Promise.all([listExpenses(tenant, filters), canWrite ? listProductOptions(tenant) : [], canWrite ? listCampaignOptions(tenant) : []]);
  const showingNonReal = filters.origin && filters.origin !== "REAL";
  const filtered = Boolean(filters.category || filters.origin || period.from || period.to);

  return (
    <>
      <PageHeader icon={Receipt} title="Gastos" description="Gastos del negocio (publicidad, software, envíos…). Los marcados como estimación no cuentan como gasto real." />
      {showingNonReal ? (
        <div className="mb-4"><Notice tone="yellow">Mostrando gastos de tipo «{label("dataOrigin", filters.origin!)}»: no son gastos reales.</Notice></div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <form className="filter-bar" role="search">
            <select name="category" defaultValue={filters.category ?? ""} aria-label="Categoría" className="field-control">
              <option value="">Todas las categorías</option>
              {optionsOf("expenseCategory").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <PeriodInputs fromYmd={period.fromYmd} toYmd={period.toYmd} />
            <button className="btn btn-secondary">Filtrar</button>
          </form>
          <ResultCount count={expenses.length} noun={["gasto", "gastos"]} filtered={filtered} clearHref="/gastos" limit={500} />
          {expenses.length === 0 ? (
            <EmptyState icon={Receipt} title={filtered ? "Sin resultados" : "Sin gastos"}
              description={filtered ? "Ningún gasto coincide con los filtros o el periodo." : "Registra los gastos para calcular el beneficio y el coste de adquisición."}
              action={filtered ? <LinkButton href="/gastos" variant="secondary">Limpiar filtros</LinkButton> : null} />
          ) : (
            <Table>
              <thead><tr><Th>Gasto</Th><Th hideBelow="sm">Categoría</Th><Th className="text-right">Importe</Th><Th hideBelow="sm">Fecha</Th></tr></thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id}>
                    <Td>
                      <TableLink href={`/gastos/${e.id}`}>{e.description}</TableLink>
                      {e.product ? <span className="mt-0.5 block text-xs/5 text-slate-500">{e.product.name}</span> : null}
                      <span className="mt-0.5 block text-xs/5 text-slate-500 sm:hidden">{label("expenseCategory", e.category)} · <span className="tabular-nums">{formatDate(e.incurredAt)}</span>{e.isEstimate ? " · Estimación" : ""}</span>
                    </Td>
                    <Td hideBelow="sm"><span className="flex flex-wrap items-center gap-1">{label("expenseCategory", e.category)}{e.isEstimate ? <Badge tone="yellow">Estimación</Badge> : null}</span></Td>
                    <Td className="text-right tabular-nums">{formatMoney(e.amount, e.currency)}</Td>
                    <Td hideBelow="sm" className="whitespace-nowrap tabular-nums">{formatDate(e.incurredAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
        {canWrite ? (
          <Card icon={Plus} title="Registrar gasto" description="Publicidad, software, envíos… con su fecha e importe.">
            <ActionForm action={createExpenseAction} className="flex flex-col gap-4">
              <ExpenseFields products={products} campaigns={campaigns} orgCurrency={period.currency} />
              <SubmitButton className="w-full">Registrar gasto</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </>
  );
}
