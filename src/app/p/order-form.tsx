"use client";

import { useActionState, useState } from "react";
import { AlertCircle, ArrowRight, Banknote, CheckCircle2, Loader2 } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { leadCheckboxClass, leadInputClass } from "@/lib/lead-form-style";
import { submitLeadAction, type LeadFormState } from "./actions";
import { Field, type LeadFormProps } from "./lead-form";

const TEXT_FIELDS = ["firstName", "phone", "city", "address", "notes"] as const;
type Values = Partial<Record<(typeof TEXT_FIELDS)[number], string>> & { consent?: boolean };

/** Pedido contra entrega. El total es informativo: el servidor usa siempre el precio aprobado de la oferta. */
export function OrderForm({ price, currency, maxUnits, ...props }: Omit<LeadFormProps, "askPhone" | "marketingOptIn"> & { price: string; currency: string; maxUnits: number }) {
  const [values, setValues] = useState<Values & { attempt: number }>({ attempt: 0 });
  const [quantity, setQuantity] = useState(1);
  const [state, action, pending] = useActionState(async (prev: LeadFormState, formData: FormData) => {
    // React vacía el formulario tras cada envío: guardamos lo escrito para devolverlo si hay errores.
    const next: Values = { consent: formData.has("consent") };
    for (const key of TEXT_FIELDS) next[key] = String(formData.get(key) ?? "");
    setValues((v) => ({ ...next, attempt: v.attempt + 1 }));
    return submitLeadAction(prev, formData);
  }, null);

  if (state?.status === "ok") {
    return (
      <div role="status" className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center text-emerald-900">
        <CheckCircle2 aria-hidden className="h-8 w-8 text-emerald-600" />
        <p className="font-semibold">¡Recibimos tu pedido!</p>
        <p className="text-sm">Te contactaremos por teléfono o WhatsApp para confirmar la entrega.</p>
      </div>
    );
  }
  const input = `${leadInputClass} ${props.inputClass}`;
  const consentError = state?.status === "error" ? state.fieldErrors?.consent?.[0] : undefined;
  const text = (name: (typeof TEXT_FIELDS)[number], label: string, attrs: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Field name={name} label={label} state={state}>
      {(f) => <input id={f.id} name={name} defaultValue={values[name]} aria-invalid={f.invalid || undefined} aria-describedby={f.describedBy} className={input} {...attrs} />}
    </Field>
  );
  return (
    <form action={action} className="flex flex-col gap-4" noValidate aria-busy={pending || undefined}>
      <input type="hidden" name="orgSlug" value={props.orgSlug} />
      <input type="hidden" name="pageSlug" value={props.pageSlug} />
      <input type="hidden" name="sectionId" value={props.sectionId} />
      {Object.entries(props.hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {/* Campo trampa: oculto para personas; los robots suelen rellenarlo. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>No rellenar <input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div key={values.attempt} className="contents">
        {text("firstName", "Nombre y apellido", { required: true, maxLength: 100, autoComplete: "name" })}
        {text("phone", "Celular", { required: true, maxLength: 40, type: "tel", inputMode: "tel", autoComplete: "tel" })}
        {text("city", "Ciudad", { required: true, maxLength: 120, autoComplete: "address-level2" })}
        {text("address", "Dirección de entrega", { required: true, maxLength: 300, autoComplete: "street-address", placeholder: "Calle, número, barrio, apto." })}
        {text("notes", "Indicaciones para la entrega (opcional)", { maxLength: 300 })}
        <Field name="quantity" label="Cantidad" state={state}>
          {(f) => (
            <select id={f.id} name="quantity" defaultValue={quantity} onChange={(e) => setQuantity(Number(e.target.value))} aria-invalid={f.invalid || undefined} aria-describedby={f.describedBy} className={input}>
              {Array.from({ length: maxUnits }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          )}
        </Field>
        <p className="flex flex-wrap items-center justify-between gap-2 border-y border-current/10 py-3 text-sm" aria-live="polite">
          <span className="flex items-center gap-1.5"><Banknote aria-hidden className="size-4 text-[var(--accent-ink)]" /> Pagas al recibir</span>
          <strong className="text-lg tabular-nums">{formatMoney(Number(price) * quantity, currency)}</strong>
        </p>
        <div className="flex flex-col gap-1.5">
          <label className={`flex cursor-pointer items-start gap-3 text-left text-sm leading-relaxed ${props.mutedClass}`}>
            <input type="checkbox" name="consent" required defaultChecked={values.consent} aria-invalid={consentError ? true : undefined} className={leadCheckboxClass} />
            <span>
              Autorizo a {props.organizationName} a tratar mis datos para gestionar y entregar este pedido y contactarme sobre él
              {props.privacyPolicyUrl ? <>{" "}según su <a href={props.privacyPolicyUrl} target="_blank" rel="noopener noreferrer nofollow" className="font-medium underline underline-offset-2">política de privacidad</a></> : null}.
            </span>
          </label>
          {consentError ? <p className="flex items-start gap-1.5 text-left text-sm text-red-600"><AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{consentError}</p> : null}
        </div>
      </div>
      {state?.status === "error" ? (
        <p role="alert" className={state.fieldErrors ? "sr-only" : "flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm text-red-800"}>
          <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-4 text-base font-semibold text-[var(--accent-fg)] shadow-sm transition group-data-[estilo=premium]/pagina:rounded-full hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] active:scale-[0.99] disabled:opacity-60"
      >
        {pending ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : null}
        {pending ? "Enviando…" : props.ctaLabel}
        {pending ? null : <ArrowRight aria-hidden className="h-5 w-5" />}
      </button>
    </form>
  );
}
