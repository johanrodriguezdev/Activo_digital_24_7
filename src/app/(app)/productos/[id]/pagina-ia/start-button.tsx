import { Sparkles } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, ICON_STROKE, LinkButton, type ButtonSize, type ButtonVariant, type Tone } from "@/components/ui";
import { label } from "@/lib/labels";
import { startSalesPageFlowAction } from "./actions";

const ACTIVE_TONE: Record<string, Tone> = { QUEUED: "blue", RUNNING: "blue", WAITING_APPROVAL: "yellow" };

/**
 * «Crear embudo con IA» o, si ya hay un flujo sin terminar para el producto, «Ver el flujo en
 * curso» con su estado. Se usa en la ficha del producto y en la del embudo.
 */
export function SalesPageFlowButton({
  productId,
  active,
  variant = "secondary",
  size,
  className,
  buttonClassName,
}: {
  productId: string;
  active: { id: string; status: string } | null;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Clases del contenedor (el formulario o el enlace). */
  className?: string;
  buttonClassName?: string;
}) {
  if (active) {
    return (
      <LinkButton variant={variant} size={size} href={`/productos/${productId}/pagina-ia/${active.id}`} className={[className, buttonClassName].filter(Boolean).join(" ")}>
        Ver el flujo en curso
        <Badge dot tone={ACTIVE_TONE[active.status] ?? "gray"}>{label("salesPageFlowStatus", active.status)}</Badge>
      </LinkButton>
    );
  }
  return (
    <ActionForm action={startSalesPageFlowAction} className={className}>
      <input type="hidden" name="productId" value={productId} />
      <SubmitButton variant={variant} size={size} pendingText="Iniciando…" className={buttonClassName}>
        <Sparkles className={variant === "primary" ? "h-4 w-4" : "h-4 w-4 text-brand-600"} strokeWidth={ICON_STROKE} aria-hidden />
        Crear embudo con IA
      </SubmitButton>
    </ActionForm>
  );
}
