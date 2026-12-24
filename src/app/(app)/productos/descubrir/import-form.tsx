import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { DescriptionList, Notice } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { AUTO_IMPORT_SKIP_LABELS } from "@/server/modules/jobs/results";
import type { CandidateDetail } from "@/server/modules/catalog/service";
import { importCandidateAction } from "./actions";
import { AssumptionTag, UnknownValue } from "./parts";
import { UNKNOWN_REASON } from "./labels";

// Confirmación de «Importar como producto» (§8.9). Componente de servidor que usa `ActionForm` (cliente):
// no necesita estado propio. La confirmación modal la da `confirmMessage`.

const SIMULATED_SUFFIX = " (simulado)";

export function ImportForm({ detail }: { detail: CandidateDetail }) {
  const c = detail.candidate;
  const isTest = c.dataOrigin === "TEST";
  const productName = isTest ? `${c.name}${SIMULATED_SUFFIX}` : c.name;
  const shipping = detail.assumptions.shippingCost;
  const eligibility = detail.autoImport.eligibility;
  return (
    <ActionForm
      action={importCandidateAction.bind(null, c.id)}
      confirmMessage={`Se creará «${productName}» como producto en borrador. No se hace ningún pedido en Dropi.`}
      confirmLabel="Importar"
    >
      <DescriptionList
        columns={1}
        items={[
          { term: "Nombre", value: productName },
          { term: "Tipo y estado", value: "Físico · Borrador" },
          { term: "Proveedor", value: isTest ? "Catálogo simulado" : "Dropi" },
          { term: "Costo", value: c.supplierCost === null ? <UnknownValue reason={UNKNOWN_REASON.catalog} /> : formatMoney(c.supplierCost, c.currency) },
          { term: "Precio de venta", value: c.suggestedPrice === null ? "El que indiques abajo" : formatMoney(c.suggestedPrice, c.currency) },
          {
            term: "Envío",
            value: shipping === null ? "0 (sin indicar)" : <span className="inline-flex items-center gap-2">{formatMoney(shipping, c.currency)} <AssumptionTag /></span>,
          },
          { term: "Imágenes", value: `${Math.min(10, c.imageUrls.length)} de ${c.imageUrls.length}` },
        ]}
      />
      {c.suggestedPrice === null ? (
        <TextField
          className="mt-4"
          name="price"
          label="Precio de venta (COP)"
          type="number"
          required
          min={1}
          step={1}
          inputMode="numeric"
          hint="Dropi no trae precio sugerido para este producto. Indica el tuyo."
        />
      ) : null}
      <div className="mt-4 flex flex-col gap-3 empty:hidden">
        {shipping === null ? <Notice tone="yellow">Envío sin indicar: se guardará en 0. Revísalo en la ficha.</Notice> : null}
        {c.supplierCost === null ? <Notice tone="yellow">Costo del proveedor desconocido: se guardará en 0. Revísalo en la ficha.</Notice> : null}
        {isTest ? <Notice tone="yellow">Es un candidato del catálogo simulado: el producto llevará « (simulado)» en el nombre.</Notice> : null}
        {c.verdict === "DESCARTAR" ? <Notice tone="yellow">La clasificación es «Descartar». Puedes importarlo igualmente si lo has revisado.</Notice> : null}
      </div>
      {eligibility ? (
        <p className="mt-3 text-xs/5 text-slate-500">
          Importación automática: {eligibility.ok ? "sí cumpliría las reglas." : `no, ${AUTO_IMPORT_SKIP_LABELS[eligibility.reason] ?? "desconocido"}.`}
        </p>
      ) : null}
      <SubmitButton className="mt-4 w-full" pendingText="Importando…">
        Importar como producto
      </SubmitButton>
    </ActionForm>
  );
}
