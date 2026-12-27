"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { leadCheckboxClass, leadInputClass } from "@/lib/lead-form-style";
import { submitLeadAction, type LeadFormState } from "./actions";

export interface LeadFormProps {
  orgSlug: string;
  pageSlug: string;
  sectionId: string;
  ctaLabel: string;
  askPhone: boolean;
  marketingOptIn: boolean;
  organizationName: string;
  privacyPolicyUrl: string | null;
  hidden: Record<string, string>;
  inputClass: string;
  mutedClass: string;
}

type Values = { firstName?: string; email?: string; phone?: string; consent?: boolean; marketing?: boolean };

export function Field({ name, label, state, children }: { name: string; label: string; state: LeadFormState; children: (props: { id: string; invalid: boolean; describedBy?: string }) => ReactNode }) {
  const id = useId();
  const message = state?.status === "error" ? state.fieldErrors?.[name]?.[0] : undefined;
  return (
    <div className="flex flex-col gap-1.5 text-left">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children({ id, invalid: Boolean(message), describedBy: message ? `${id}-error` : undefined })}
      {message ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-red-600">
          <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Formulario público de captación. El consentimiento es explícito y nunca está marcado por defecto. */
export function LeadForm(props: LeadFormProps) {
  // React vacía el formulario tras cada envío: guardamos lo escrito para devolverlo si hay errores.
  const [values, setValues] = useState<Values & { attempt: number }>({ attempt: 0 });
  const [state, action, pending] = useActionState(async (prev: LeadFormState, formData: FormData) => {
    const text = (key: string) => (typeof formData.get(key) === "string" ? (formData.get(key) as string) : "");
    setValues((v) => ({
      attempt: v.attempt + 1,
      firstName: text("firstName"),
      email: text("email"),
      phone: text("phone"),
      consent: formData.has("consent"),
      marketing: formData.has("marketing"),
    }));
    return submitLeadAction(prev, formData);
  }, null);

  if (state?.status === "ok") {
    return (
      <div role="status" className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center text-emerald-900">
        <CheckCircle2 aria-hidden className="h-8 w-8 text-emerald-600" />
        <p className="font-semibold">¡Gracias! Hemos recibido tus datos.</p>
      </div>
    );
  }
  const input = `${leadInputClass} ${props.inputClass}`;
  const consentError = state?.status === "error" ? state.fieldErrors?.consent?.[0] : undefined;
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
        <Field name="firstName" label="Nombre" state={state}>
          {(f) => <input id={f.id} name="firstName" required maxLength={100} autoComplete="given-name" placeholder="Tu nombre" defaultValue={values.firstName} aria-invalid={f.invalid || undefined} aria-describedby={f.describedBy} className={input} />}
        </Field>
        <Field name="email" label="Email" state={state}>
          {(f) => <input id={f.id} name="email" type="email" inputMode="email" required maxLength={320} autoComplete="email" placeholder="tu@email.com" defaultValue={values.email} aria-invalid={f.invalid || undefined} aria-describedby={f.describedBy} className={input} />}
        </Field>
        {props.askPhone ? (
          <Field name="phone" label="Teléfono" state={state}>
            {(f) => <input id={f.id} name="phone" type="tel" inputMode="tel" required maxLength={40} autoComplete="tel" defaultValue={values.phone} aria-invalid={f.invalid || undefined} aria-describedby={f.describedBy} className={input} />}
          </Field>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label className={`flex cursor-pointer items-start gap-3 text-left text-sm leading-relaxed ${props.mutedClass}`}>
            <input type="checkbox" name="consent" required defaultChecked={values.consent} aria-invalid={consentError ? true : undefined} className={leadCheckboxClass} />
            <span>
              Acepto que {props.organizationName} trate mis datos para contactarme sobre esta propuesta
              {props.privacyPolicyUrl ? (
                <>
                  {" "}según su{" "}
                  <a href={props.privacyPolicyUrl} target="_blank" rel="noopener noreferrer nofollow" className="font-medium underline underline-offset-2">política de privacidad</a>
                </>
              ) : null}
              .
            </span>
          </label>
          {consentError ? (
            <p className="flex items-start gap-1.5 text-left text-sm text-red-600"><AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{consentError}</p>
          ) : null}
        </div>
        {props.marketingOptIn ? (
          <label className={`flex cursor-pointer items-start gap-3 text-left text-sm leading-relaxed ${props.mutedClass}`}>
            <input type="checkbox" name="marketing" defaultChecked={values.marketing} className={leadCheckboxClass} />
            <span>Quiero recibir novedades por email (opcional, puedo darme de baja cuando quiera).</span>
          </label>
        ) : null}
      </div>
      {state?.status === "error" && !state.fieldErrors ? (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm text-red-800">
          <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{state.message}
        </p>
      ) : state?.status === "error" ? (
        <p role="alert" className="sr-only">{state.message}</p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="group mt-1 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-3.5 text-base font-semibold text-[var(--accent-fg)] shadow-sm transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] active:scale-[0.99] disabled:opacity-60"
      >
        {pending ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : null}
        {pending ? "Enviando…" : props.ctaLabel}
        {pending ? null : <ArrowRight aria-hidden className="h-5 w-5 transition-transform group-hover:translate-x-0.5" />}
      </button>
    </form>
  );
}
