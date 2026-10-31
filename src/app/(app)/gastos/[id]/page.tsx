import type { Metadata } from "next";
import { ActionForm, FormActions, SubmitButton } from "@/components/form";
import { Card, OriginBadge, PageHeader } from "@/components/ui";
import { formatDateTime, formatMoney } from "@/lib/format";
import { getExpense } from "@/server/modules/finance/expenses";
import { listCampaignOptions } from "@/server/modules/campaigns/service";
import { listProductOptions } from "@/server/modules/products/service";
import { orNotFound, periodFromParams } from "@/server/pages";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { deleteExpenseAction, updateExpenseAction } from "../actions";
import { ExpenseFields } from "../expense-fields";

export const metadata: Metadata = { title: "Gasto" };

export default async function ExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const tenant = await requireTenant();
  const { id } = await params;
  const expense = await orNotFound(getExpense(tenant, id));
  const canWrite = can(tenant, "data:write");
  const [products, campaigns, org] = await Promise.all([canWrite ? listProductOptions(tenant) : [], canWrite ? listCampaignOptions(tenant) : [], periodFromParams(tenant, {})]);

  return (
    <>
      <PageHeader back={{ href: "/gastos", label: "Gastos" }}
        title={expense.description}
        description={`${formatMoney(expense.amount, expense.currency)} · registrado ${formatDateTime(expense.createdAt)}`}
        actions={expense.dataOrigin !== "REAL" ? <OriginBadge origin={expense.dataOrigin} /> : null}
      />
      {canWrite ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <Card title="Editar gasto" className="xl:col-span-2">
            <ActionForm action={updateExpenseAction.bind(null, expense.id)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <ExpenseFields products={products} campaigns={campaigns} orgCurrency={org.currency} defaults={{ ...expense, amount: expense.amount.toFixed(2) }} />
              <FormActions><SubmitButton>Guardar cambios</SubmitButton></FormActions>
            </ActionForm>
          </Card>
          <Card title="Eliminar">
            <p className="mb-3 text-sm text-slate-600">Se borra el gasto; queda una copia en el registro de auditoría.</p>
            <ActionForm action={deleteExpenseAction.bind(null, expense.id)} confirmMessage="¿Eliminar este gasto?">
              <SubmitButton variant="secondary" destructive>Eliminar gasto</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      ) : null}
    </>
  );
}
