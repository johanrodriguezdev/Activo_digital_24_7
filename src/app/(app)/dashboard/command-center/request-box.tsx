import { ActionForm, SubmitButton, TextAreaField } from "@/components/form";
import { sendMessageAction } from "./actions";

/** Caja «¿Qué quieres hacer?»: la usan el panel y el Centro de mando. */
export function RequestBox({ workflowId, label = "¿Qué quieres vender o resolver?", rows = 3 }: { workflowId?: string; label?: string; rows?: number }) {
  return (
    <ActionForm action={sendMessageAction} className="flex flex-col gap-3">
      {workflowId ? <input type="hidden" name="workflowId" value={workflowId} /> : null}
      <TextAreaField name="message" label={label} rows={rows} maxLength={2000} placeholder="Ej.: Quiero vender un curso de costura desde cero para principiantes a 120.000" required />
      <div className="flex justify-end"><SubmitButton pendingText="Pensando…">Enviar</SubmitButton></div>
    </ActionForm>
  );
}
