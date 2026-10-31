import { Copy } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/form";
import { buttonClass, ICON_STROKE } from "@/components/ui";
import { duplicateProductAction } from "./actions";

/** Texto de confirmación común: avisa de que las imágenes subidas no se copian (S-7). */
function confirmText(name: string) {
  return `Se creará «Copia de ${name}» en borrador. Las imágenes subidas no se copian.`;
}

/** Botón «Duplicar» de la cabecera de la ficha. */
export function DuplicateButton({ productId, name }: { productId: string; name: string }) {
  return (
    <ActionForm action={duplicateProductAction.bind(null, productId)} confirmMessage={confirmText(name)} confirmLabel="Duplicar">
      <SubmitButton variant="secondary" pendingText="Duplicando…">
        <Copy className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
        Duplicar
      </SubmitButton>
    </ActionForm>
  );
}

/** Botón solo icono para el listado (tabla y cuadrícula). */
export function DuplicateIconButton({
  productId,
  name,
  variant = "ghost",
  className,
}: {
  productId: string;
  name: string;
  variant?: "ghost" | "secondary";
  className?: string;
}) {
  return (
    <ActionForm action={duplicateProductAction.bind(null, productId)} confirmMessage={confirmText(name)} confirmLabel="Duplicar" className={className}>
      <button type="submit" className={buttonClass(variant, "w-10 px-0 sm:w-8", "sm")} aria-label={`Duplicar ${name}`} title="Duplicar">
        <Copy className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
      </button>
    </ActionForm>
  );
}
