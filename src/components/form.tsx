"use client";

import { Children, createContext, useActionState, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Eye, EyeOff, ImageUp, Loader2, Plus } from "lucide-react";
import clsx from "clsx";
import type { ActionState } from "@/lib/action-state";
import { formatBytes } from "@/lib/format";
import { Thumbnail } from "./media";
import { buttonClass, ICON_STROKE, type ButtonSize, type ButtonVariant } from "./ui";

type FormContextValue = { state: ActionState };
const FormContext = createContext<FormContextValue>({ state: null });

type ServerAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Formulario conectado a una Server Action: muestra el mensaje de resultado, los errores
 * por campo y conserva los valores escritos cuando la validación falla.
 */
export function ActionForm({
  action,
  children,
  className,
  confirmMessage,
  confirmLabel = "Confirmar",
  id,
}: {
  action: ServerAction;
  children: ReactNode;
  className?: string;
  /** Id del formulario: permite enviarlo con un botón de fuera (`<button form={id}>`), p. ej. desde una fila de tabla. */
  id?: string;
  /**
   * Pide confirmación antes de enviar (operaciones sensibles). Un botón con `data-confirm` usa su propio
   * mensaje; en él, «{n}» se sustituye por el número de casillas `ids` marcadas. Si solo hay una marcada y
   * el botón trae `data-confirm-one` (prop `confirmOne` de `SubmitButton`), se usa ese texto en singular.
   */
  confirmMessage?: string;
  confirmLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmed = useRef(false);
  const submitter = useRef<HTMLElement | null>(null);
  const confirmId = useId();
  const [dialogMessage, setDialogMessage] = useState(confirmMessage);
  const [dialogDanger, setDialogDanger] = useState(false);
  // Tras un error se vuelven a montar los campos con los valores enviados; tras un envío
  // correcto React 19 reinicia el formulario por sí mismo.
  const key = state && !state.ok ? JSON.stringify(state.values ?? {}) : "base";

  // Tras responder, lleva al usuario al primer campo con error o al mensaje.
  useEffect(() => {
    const form = formRef.current;
    if (!form || !state) return;
    const invalid = form.querySelector<HTMLElement>("[aria-invalid=true]");
    if (!state.ok && invalid) {
      invalid.focus({ preventScroll: true });
      invalid.scrollIntoView({ block: "center", behavior: "smooth" });
    } else if (state.message) {
      form.querySelector("[data-form-message]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [state]);

  return (
    <FormContext value={{ state }}>
      <form
        ref={formRef}
        id={id}
        action={formAction}
        className={className}
        noValidate
        aria-busy={pending || undefined}
        onSubmit={(event) => {
          const button = (event.nativeEvent as SubmitEvent).submitter;
          const selected = event.currentTarget.querySelectorAll('input[name="ids"]:checked').length;
          const own = (selected === 1 && button?.dataset.confirmOne) || button?.dataset.confirm;
          // Sin casillas marcadas no se pregunta: el servidor responde qué falta.
          const message = own ? (own.includes("{n}") && selected === 0 ? undefined : own.replaceAll("{n}", String(selected))) : confirmMessage;
          if (!message || confirmed.current) {
            confirmed.current = false;
            return;
          }
          event.preventDefault();
          submitter.current = button;
          setDialogMessage(message);
          setDialogDanger(button?.dataset.confirmTone === "danger");
          dialogRef.current?.showModal();
        }}
      >
        <FormMessage />
        <div key={key} className="contents">
          {children}
        </div>
        <dialog
          ref={dialogRef}
          aria-labelledby={confirmId}
          className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-[2px] open:animate-[dialog-in_150ms_ease-out]"
        >
          <div className="flex gap-3 p-5">
            <span aria-hidden className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <CircleAlert className="h-5 w-5" strokeWidth={ICON_STROKE} />
            </span>
            <div>
              <p id={confirmId} className="font-semibold">¿Seguro que quieres continuar?</p>
              <p className="mt-1 text-sm text-slate-600">{dialogMessage}</p>
            </div>
          </div>
          <div className="flex justify-end gap-2 rounded-b-2xl border-t border-slate-100 bg-slate-50 px-5 py-3">
            <button type="button" className={buttonClass("secondary")} onClick={() => dialogRef.current?.close()}>Cancelar</button>
            <button
              type="button"
              autoFocus
              className={buttonClass(dialogDanger ? "danger" : "primary")}
              onClick={() => {
                dialogRef.current?.close();
                confirmed.current = true;
                formRef.current?.requestSubmit(submitter.current ?? undefined);
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </dialog>
      </form>
    </FormContext>
  );
}

// En móvil la etiqueta transparente amplía la zona pulsable de la casilla a unos 40 × 40 px; el margen
// negativo compensa el relleno para que la fila de la tabla no crezca. Desde `sm` no cambia nada.
const CHECKBOX_TARGET = "-m-3 inline-flex p-3 sm:m-0 sm:p-0";

/** Casilla «marcar todas»: marca o desmarca las casillas `ids` de su formulario. */
export function SelectAllCheckbox({ label = "Marcar todas" }: { label?: string }) {
  return (
    <label className={CHECKBOX_TARGET}>
      <input
        type="checkbox"
        aria-label={label}
        className="h-4 w-4 rounded border-slate-300 accent-brand-600"
        onChange={(event) => {
          const { checked, form } = event.currentTarget;
          form?.querySelectorAll<HTMLInputElement>('input[name="ids"]').forEach((input) => { input.checked = checked; });
        }}
      />
    </label>
  );
}

/** Casilla de una fila en las listas con acciones en bloque: envía su `value` en `ids`. */
export function RowCheckbox({ value, label }: { value: string; label: string }) {
  return (
    <label className={CHECKBOX_TARGET}>
      <input type="checkbox" name="ids" value={value} aria-label={label} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600" />
    </label>
  );
}

function FormMessage() {
  const { state } = useContext(FormContext);
  if (!state?.message) return null;
  const Icon = state.ok ? CircleCheck : CircleAlert;
  return (
    <p
      data-form-message
      role={state.ok ? "status" : "alert"}
      className={clsx(
        "mb-4 flex items-start gap-3 rounded-card border px-4 py-3 text-sm/5 [grid-column:1/-1]",
        state.ok ? "border-emerald-200 bg-emerald-50/70 text-emerald-900" : "border-red-200 bg-red-50/70 text-red-900",
      )}
    >
      <Icon aria-hidden className={clsx("mt-0.5 h-4 w-4 shrink-0", state.ok ? "text-emerald-600" : "text-red-600")} strokeWidth={ICON_STROKE} />
      <span>{state.message}</span>
    </p>
  );
}

function useFieldState(name: string, defaultValue?: string | number | null) {
  const { state } = useContext(FormContext);
  const errors = state?.fieldErrors?.[name];
  const value = state && !state.ok && state.values && name in state.values ? state.values[name] : defaultValue ?? undefined;
  return { errors, value: value === null ? undefined : value };
}

/** Lleva la cuenta de caracteres de un campo con `maxLength` (en campos cortos no aporta). */
function useCharCount(maxLength: number | undefined, value: unknown) {
  const [length, setLength] = useState(() => (value === undefined ? 0 : String(value).length));
  const counter = maxLength && maxLength > 20 ? (
    <span aria-hidden className={clsx("text-xs tabular-nums", length > maxLength * 0.9 ? "text-amber-700" : "text-slate-500")}>
      {length}/{maxLength}
    </span>
  ) : null;
  return { counter, track: (text: string) => maxLength && setLength(text.length) };
}

function describedBy(id: string, hint: unknown, errors?: string[]) {
  return clsx(hint ? `${id}-hint` : null, errors?.length ? `${id}-error` : null) || undefined;
}

function FieldShell({ id, label, hint, errors, required, aside, children, className }: {
  id: string; label: string; hint?: ReactNode; errors?: string[]; required?: boolean; aside?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <div className={clsx("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm/5 font-medium text-slate-700">
          {label}
          {required ? <span className="ml-0.5 text-red-600" aria-hidden>*</span> : null}
        </label>
        {aside}
      </div>
      {children}
      {errors?.length ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-xs/5 font-medium text-red-700">
          <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
          {errors.join(" ")}
        </p>
      ) : null}
      {hint ? <p id={`${id}-hint`} className="text-xs/5 text-slate-500">{hint}</p> : null}
    </div>
  );
}

type BaseFieldProps = { name: string; label: string; hint?: ReactNode; className?: string };

export function TextField({ name, label, hint, className, defaultValue, type = "text", onChange, ...props }: BaseFieldProps & Omit<ComponentProps<"input">, "name" | "defaultValue"> & { defaultValue?: string | number | null }) {
  const id = useId();
  const { errors, value } = useFieldState(name, defaultValue);
  const { counter, track } = useCharCount(props.maxLength, value);
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const input = (
    <input
      id={id}
      name={name}
      type={isPassword && visible ? "text" : type}
      defaultValue={value}
      aria-invalid={errors?.length ? true : undefined}
      aria-describedby={describedBy(id, hint, errors)}
      className={clsx("field-control block w-full", isPassword && "pr-10")}
      onChange={(event) => {
        track(event.currentTarget.value);
        onChange?.(event);
      }}
      {...props}
    />
  );
  return (
    <FieldShell id={id} label={label} hint={hint} errors={errors} required={props.required} aside={counter} className={className}>
      {isPassword ? (
        <div className="relative">
          {input}
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={visible}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-700"
          >
            {visible ? <EyeOff aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} /> : <Eye aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />}
          </button>
        </div>
      ) : input}
    </FieldShell>
  );
}

export function TextAreaField({ name, label, hint, className, defaultValue, rows = 3, onChange, style, ...props }: BaseFieldProps & Omit<ComponentProps<"textarea">, "name" | "defaultValue"> & { defaultValue?: string | null }) {
  const id = useId();
  const { errors, value } = useFieldState(name, defaultValue);
  const { counter, track } = useCharCount(props.maxLength, value);
  return (
    <FieldShell id={id} label={label} hint={hint} errors={errors} required={props.required} aside={counter} className={className}>
      <textarea
        id={id}
        name={name}
        rows={rows}
        defaultValue={value}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={describedBy(id, hint, errors)}
        // Crece con el contenido a partir de las filas indicadas, hasta un máximo con desplazamiento.
        className="field-control block max-h-[32rem] w-full resize-y leading-5 [field-sizing:content]"
        style={{ minHeight: `calc(${rows * 1.25}rem + 1.125rem)`, ...style }}
        onChange={(event) => {
          track(event.currentTarget.value);
          onChange?.(event);
        }}
        {...props}
      />
    </FieldShell>
  );
}

export function SelectField({ name, label, hint, className, defaultValue, options, placeholder, ...props }: BaseFieldProps & Omit<ComponentProps<"select">, "name" | "defaultValue"> & {
  defaultValue?: string | null; options: { value: string; label: string }[]; placeholder?: string;
}) {
  const id = useId();
  const { errors, value } = useFieldState(name, defaultValue);
  return (
    <FieldShell id={id} label={label} hint={hint} errors={errors} required={props.required} className={className}>
      <select
        id={id}
        name={name}
        defaultValue={value ?? ""}
        aria-invalid={errors?.length ? true : undefined}
        aria-describedby={describedBy(id, hint, errors)}
        className="field-control block w-full"
        {...props}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </FieldShell>
  );
}

export interface RadioCardOption {
  value: string;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
}

/** Grupo de opciones en tarjetas. Conserva la elección cuando la validación falla. */
export function RadioCardsField({ name, legend, options, defaultValue, className, gridClassName = "sm:grid-cols-2", hideLegend = false }: {
  name: string; legend: string; options: RadioCardOption[]; defaultValue?: string; className?: string; gridClassName?: string;
  /** Oculta la leyenda a la vista (sigue disponible para lectores de pantalla), p. ej. si la sección ya la titula. */
  hideLegend?: boolean;
}) {
  const { errors, value } = useFieldState(name, defaultValue);
  const selected = typeof value === "string" && options.some((o) => o.value === value) ? value : options[0]?.value;
  return (
    <fieldset className={className}>
      <legend className={hideLegend ? "sr-only" : "mb-2 text-sm font-medium text-slate-700"}>{legend}</legend>
      <div className={clsx("grid grid-cols-1 gap-2.5", gridClassName)}>
        {options.map((option) => (
          <label
            key={option.value}
            className="group relative flex cursor-pointer gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-sm shadow-xs transition hover:border-brand-300 hover:bg-brand-50/40 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/70 has-[:checked]:ring-1 has-[:checked]:ring-brand-500 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500"
          >
            <input type="radio" name={name} value={option.value} defaultChecked={option.value === selected} className="peer sr-only" />
            <span
              aria-hidden
              className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white transition peer-checked:border-brand-600 peer-checked:bg-brand-600"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white opacity-0 transition group-has-[:checked]:opacity-100" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-slate-900">{option.title}</span>
              {option.description ? <span className="mt-0.5 block text-slate-600">{option.description}</span> : null}
              {option.meta ? <span className="mt-1.5 block text-xs text-slate-500">{option.meta}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {errors?.length ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs/5 font-medium text-red-700">
          <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
          {errors.join(" ")}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Interruptor de sí/no. Envía siempre un valor ("true" o "false"). */
export function CheckboxField({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: ReactNode; defaultChecked?: boolean }) {
  const id = useId();
  const { state } = useContext(FormContext);
  const checked = state && !state.ok && state.values ? state.values[name] === "true" : defaultChecked;
  return (
    <div className="flex items-start gap-3">
      <input type="hidden" name={name} value="false" />
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          name={name}
          value="true"
          defaultChecked={checked}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden
          className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-brand-600 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2"
        />
        <span aria-hidden className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
      <div>
        <label htmlFor={id} className="cursor-pointer text-sm/5 font-medium text-slate-800">{label}</label>
        {hint ? <p id={`${id}-hint`} className="text-xs/5 text-slate-500">{hint}</p> : null}
      </div>
    </div>
  );
}

export function SubmitButton({ children, variant = "primary", pendingText = "Guardando…", className, size, name, value, confirm, confirmOne, destructive, title }: {
  children: ReactNode; variant?: ButtonVariant; pendingText?: string; className?: string; size?: ButtonSize;
  /** Con `name` y `value`, solo el botón pulsado muestra el estado de envío. */
  name?: string; value?: string;
  /** Mensaje de confirmación propio (ver `ActionForm`). */
  confirm?: string;
  /** Variante en singular de `confirm` cuando solo hay una casilla `ids` marcada. */
  confirmOne?: string;
  /** Acción que borra datos: texto rojo y confirmación en rojo. */
  destructive?: boolean;
  title?: string;
}) {
  const { pending, data } = useFormStatus();
  const mine = pending && (!name || data?.get(name) === value);
  return (
    <button type="submit" name={name} value={value} data-confirm={confirm} data-confirm-one={confirmOne} data-confirm-tone={destructive || variant === "danger" ? "danger" : undefined} title={title} disabled={pending} aria-busy={mine}
      className={buttonClass(variant, clsx(destructive && variant !== "danger" && "text-red-700 hover:bg-red-50 hover:text-red-800", className), size)}>
      {mine ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE} /> : null}
      {mine ? pendingText : children}
    </button>
  );
}

const SECTION_COLUMNS = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" } as const;

/** Bloque de un formulario largo: título y explicación a la izquierda, campos a la derecha. */
export function FormSection({ id, title, description, columns = 2, hidden, children }: {
  /** Ancla para enlazar a la sección (p. ej. `/productos/[id]/editar#precio`). */
  id?: string; title: string; description?: ReactNode; columns?: keyof typeof SECTION_COLUMNS;
  /** Oculta la sección sin quitarla del formulario: sus campos se siguen enviando. */
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset id={id} hidden={hidden} className="@container scroll-mt-6 border-t border-slate-200/80 pt-6 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      {/* La columna lateral aparece solo cuando el formulario tiene anchura suficiente. */}
      <div className="grid grid-cols-1 gap-x-10 gap-y-4 @3xl:grid-cols-[14rem_minmax(0,1fr)]">
        <div aria-hidden>
          <p className="text-sm/5 font-semibold text-slate-900">{title}</p>
          {description ? <p className="mt-1 text-[13px]/5 text-pretty text-slate-500">{description}</p> : null}
        </div>
        <div className={clsx("grid grid-cols-1 gap-x-4 gap-y-5", SECTION_COLUMNS[columns])}>{children}</div>
      </div>
    </fieldset>
  );
}

/** Barra de acciones al pie del formulario; queda fija abajo mientras se desplaza. */
export function FormActions({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-5 -mb-5 mt-2 flex flex-wrap items-center justify-end gap-3 rounded-b-card border-t border-slate-200/80 bg-white/90 px-5 py-3 backdrop-blur supports-[backdrop-filter]:bg-white/75 max-sm:[&>.btn]:flex-1 [grid-column:1/-1]">
      {hint ? <p className="basis-full text-xs/5 text-slate-500 sm:mr-auto sm:basis-auto">{hint}</p> : null}
      {children}
    </div>
  );
}

/**
 * Filas repetibles (p. ej. líneas de un pedido). Todas se envían, pero solo se muestran las
 * necesarias; tras un error se muestran también las que el usuario había rellenado.
 */
export function RepeatableRows({ prefix, initial = 1, addLabel, children }: { prefix: string; initial?: number; addLabel: string; children: ReactNode }) {
  const { state } = useContext(FormContext);
  const rows = Children.toArray(children);
  const filled = Object.entries(state && !state.ok ? state.values ?? {} : {}).reduce((max, [key, value]) => {
    const match = key.startsWith(`${prefix}.`) ? /^\d+/.exec(key.slice(prefix.length + 1)) : null;
    return match && value.trim() !== "" && !key.endsWith(".quantity") ? Math.max(max, Number(match[0]) + 1) : max;
  }, 0);
  const [count, setCount] = useState(Math.min(rows.length, Math.max(initial, filled)));
  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, i) => (
        <div key={i} hidden={i >= count}>{row}</div>
      ))}
      {count < rows.length ? (
        <button type="button" onClick={() => setCount((c) => c + 1)} className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-600 transition hover:border-brand-400 hover:bg-brand-50/50 hover:text-brand-700">
          <Plus aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
          {addLabel} <span className="text-xs font-normal text-slate-400">({count} de {rows.length})</span>
        </button>
      ) : null}
    </div>
  );
}

/**
 * Bloque plegable (`.disclosure`) que recuerda si el usuario lo abrió o cerró. Con `open` controlado
 * desde el servidor, un cambio de datos tras enviar el formulario lo cerraría y ocultaría su mensaje.
 */
export function Disclosure({ summary, defaultOpen = false, children }: { summary: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className="disclosure" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

/** Mensajes por código HTTP para un `FetchForm` (401, 403, 413, 429…). */
export type FetchStatusMessages = Partial<Record<number, string>>;

type FetchFormState = { result: ActionState; seq: number };

function isActionStateBody(value: unknown): value is NonNullable<ActionState> {
  return typeof value === "object" && value !== null && typeof (value as { ok?: unknown }).ok === "boolean";
}

/**
 * Formulario que envía `FormData` con `fetch` a un Route Handler (p. ej. la subida de imágenes, que no
 * cabe en el límite de las Server Actions). Expone el resultado por el mismo `FormContext` que
 * `ActionForm`, así que los campos muestran sus errores igual, y refresca la página si todo va bien.
 * Envía la cabecera `X-Aros-Upload: 1`, que el servidor exige (ver `src/server/http.ts`).
 */
export function FetchForm({
  endpoint,
  children,
  className,
  pendingMessage = "Enviando…",
  networkErrorMessage = "No se pudo enviar. Revisa la conexión e inténtalo de nuevo.",
  statusMessages,
}: {
  endpoint: string;
  children: ReactNode;
  className?: string;
  /** Texto que se anuncia (región `aria-live`) mientras se envía. */
  pendingMessage?: string;
  networkErrorMessage?: string;
  /** Mensaje por código de estado; tiene prioridad sobre el que envíe el servidor. */
  statusMessages?: FetchStatusMessages;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [{ result: state, seq }, formAction, pending] = useActionState(
    async (prev: FetchFormState, formData: FormData): Promise<FetchFormState> => {
      // Solo se conservan los textos: un archivo no puede volver a ponerse en un <input type="file">.
      const values = Object.fromEntries([...formData].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      let result: ActionState;
      try {
        const response = await fetch(endpoint, { method: "POST", body: formData, headers: { "X-Aros-Upload": "1" }, credentials: "same-origin" });
        const body: unknown = await response.json().catch(() => null);
        if (response.ok && isActionStateBody(body) && body.ok) {
          result = { ok: true, message: body.message };
          router.refresh();
        } else {
          const fromServer = isActionStateBody(body) ? body : null;
          result = {
            ok: false,
            message: statusMessages?.[response.status] ?? fromServer?.message ?? "No se pudo completar la operación. Inténtalo de nuevo.",
            fieldErrors: fromServer?.fieldErrors,
            values,
          };
        }
      } catch {
        result = { ok: false, message: networkErrorMessage, values };
      }
      return { result, seq: prev.seq + 1 };
    },
    { result: null, seq: 0 },
  );

  useEffect(() => {
    const form = formRef.current;
    if (!form || !state) return;
    const invalid = form.querySelector<HTMLElement>("[aria-invalid=true]");
    if (!state.ok && invalid) invalid.focus({ preventScroll: true });
    form.querySelector("[data-form-message]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state]);

  return (
    <FormContext value={{ state }}>
      <form
        ref={formRef}
        action={formAction}
        className={className}
        noValidate
        aria-busy={pending || undefined}
        onSubmit={(event) => {
          // Los campos marcan con setCustomValidity lo que ya saben que el servidor rechazará.
          const blocked = [...event.currentTarget.elements].find(
            (el): el is HTMLInputElement => el instanceof HTMLInputElement && el.validity.customError,
          );
          if (blocked) {
            event.preventDefault();
            blocked.focus();
          }
        }}
      >
        <FormMessage />
        {/* Tras cada envío se vuelven a montar los campos: con error recuperan lo escrito; con éxito quedan vacíos. */}
        <div key={seq} className="contents">
          {children}
        </div>
        <p aria-live="polite" className={clsx("text-xs/5 text-slate-500", !pending && "sr-only")}>
          {pending ? pendingMessage : ""}
        </p>
      </form>
    </FormContext>
  );
}

/**
 * Zona para elegir o soltar un archivo. El `input` invisible cubre toda la zona, así que clic, toque
 * y soltar funcionan de forma nativa. Avisa antes de enviar si el tipo o el tamaño no valen (el
 * servidor lo vuelve a comprobar con los bytes reales) y muestra una vista previa local.
 */
export function FileField({ name, label, hint, className, accept, required, maxBytes, prompt = "Elige un archivo", typeError = "Formato no admitido." }: BaseFieldProps & {
  /** Tipos MIME admitidos, separados por comas. */
  accept: string;
  required?: boolean;
  maxBytes?: number;
  prompt?: string;
  typeError?: string;
}) {
  const id = useId();
  const { errors: serverErrors } = useFieldState(name);
  const { pending } = useFormStatus();
  const [file, setFile] = useState<{ name: string; size: number; preview: string | null } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const errors = localError ? [localError] : serverErrors;
  const preview = file?.preview ?? null;

  // Libera la vista previa anterior al cambiar de archivo y al desmontar.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function check(selected: File): string | null {
    const types = accept.split(",").map((t) => t.trim());
    if (selected.size === 0) return "El archivo está vacío.";
    if (!types.includes(selected.type)) return typeError;
    if (maxBytes && selected.size > maxBytes) {
      return `La imagen pesa ${formatBytes(selected.size)}. El máximo es ${Math.round(maxBytes / (1024 * 1024))} MB.`;
    }
    return null;
  }

  return (
    <FieldShell id={id} label={label} errors={errors} required={required} className={className}>
      <div
        data-drag={drag || undefined}
        data-invalid={errors?.length ? true : undefined}
        className={clsx(
          "relative flex rounded-card border border-dashed border-slate-300 bg-slate-50/60 transition-colors hover:border-slate-400 hover:bg-slate-50",
          "has-[input:focus-visible]:border-brand-500 has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-brand-500/15",
          "data-[drag=true]:border-brand-500 data-[drag=true]:bg-brand-50/60 data-[invalid=true]:border-red-400 data-[invalid=true]:bg-red-50/40",
          file ? "items-center gap-3 px-3 py-2.5 text-left" : "flex-col items-center justify-center gap-2 px-4 py-8 text-center",
          pending && "pointer-events-none opacity-70",
        )}
      >
        {file ? (
          <>
            {preview ? <Thumbnail src={preview} alt="" size="sm" /> : null}
            <p className="min-w-0 flex-1">
              <span className="block truncate text-[13px]/5 font-medium text-slate-900">{file.name}</span>
              <span className="block text-xs/5 text-slate-500 tabular-nums">{formatBytes(file.size)}</span>
            </p>
            <span aria-hidden className={buttonClass("secondary", undefined, "sm")}>Cambiar</span>
          </>
        ) : (
          <>
            <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-500 shadow-xs ring-1 ring-slate-200">
              <ImageUp className="h-5 w-5" strokeWidth={ICON_STROKE} />
            </span>
            <p className="text-sm/5 text-slate-700"><span className="font-medium text-brand-700">{prompt}</span> o arrástrala aquí</p>
          </>
        )}
        {hint ? <p id={`${id}-hint`} className={clsx("text-xs/5 text-slate-500", file && "sr-only")}>{hint}</p> : null}
        <input
          id={id}
          type="file"
          name={name}
          accept={accept}
          required={required}
          aria-invalid={errors?.length ? true : undefined}
          aria-describedby={describedBy(id, hint, errors)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onDragEnter={() => setDrag(true)}
          onDragLeave={() => setDrag(false)}
          onDrop={() => setDrag(false)}
          onChange={(event) => {
            const input = event.currentTarget;
            const selected = input.files?.[0];
            if (!selected) {
              input.setCustomValidity("");
              setLocalError(null);
              setFile(null);
              return;
            }
            const error = check(selected);
            input.setCustomValidity(error ?? "");
            setLocalError(error);
            setFile({ name: selected.name, size: selected.size, preview: error ? null : URL.createObjectURL(selected) });
          }}
        />
      </div>
    </FieldShell>
  );
}
