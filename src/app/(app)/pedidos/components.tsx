import { Badge, type Tone } from "@/components/ui";
import { label } from "@/lib/labels";

const ORDER_TONE: Record<string, Tone> = { PENDING: "yellow", CONFIRMED: "blue", FULFILLED: "green", CANCELLED: "gray" };
const PAYMENT_TONE: Record<string, Tone> = { PENDING: "yellow", CONFIRMED: "green", FAILED: "red" };

export function OrderStatusBadge({ status }: { status: string }) {
  return <Badge tone={ORDER_TONE[status]}>{label("orderStatus", status)}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: string }) {
  return <Badge tone={PAYMENT_TONE[status]}>{label("paymentStatus", status)}</Badge>;
}

/** Filtro de periodo reutilizable (parámetros `desde` y `hasta`). */
export function PeriodInputs({ fromYmd, toYmd }: { fromYmd?: string; toYmd?: string }) {
  return (
    <>
      <label className="filter-label">Desde<input type="date" name="desde" defaultValue={fromYmd} className="field-control" /></label>
      <label className="filter-label">Hasta<input type="date" name="hasta" defaultValue={toYmd} className="field-control" /></label>
    </>
  );
}
