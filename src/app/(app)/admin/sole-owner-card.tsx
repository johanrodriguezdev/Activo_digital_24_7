import { UserCheck } from "lucide-react";
import { ActionForm, CheckboxField, FormActions, FormSection, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, cx, DescriptionList, Notice } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import type { SoleOwnerSettings } from "@/server/modules/organizations/service";
import { updateSoleOwnerSettingsAction } from "./actions";
import { soleOwnerState } from "./sole-owner-state";

const SEND_SPEND_NOTICE = "Envío de mensajes y gasto en anuncios: la regla está preparada, pero aún no hay envío ni gasto real conectados.";

function SpentThisMonth({ settings }: { settings: SoleOwnerSettings }) {
  const spent = settings.spentThisMonthCop;
  const cap = settings.switches.spendCapCop;
  if (spent === null) return <p className="text-xs/5 text-slate-600">Gastado este mes: desconocido.</p>;
  if (cap === null) {
    return (
      <p className="text-xs/5 text-slate-600 tabular-nums">
        Gastado este mes con aprobación automática: <strong className="font-medium text-slate-900">{formatMoney(spent, "COP")}</strong>. Sin tope: no se aprueba ningún gasto automáticamente.
      </p>
    );
  }
  // Porcentaje solo para el ancho de la barra; los importes se muestran con Decimal formateado.
  const pct = cap.lte(0) ? 100 : Math.min(100, spent.div(cap).times(100).toNumber());
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs/5 text-slate-600 tabular-nums">
        Gastado este mes con aprobación automática: <strong className="font-medium text-slate-900">{formatMoney(spent, "COP")}</strong> de {formatMoney(cap, "COP")}
      </p>
      <div
        role="meter"
        aria-label="Gasto automático del mes"
        aria-valuemin={0}
        aria-valuemax={cap.toNumber()}
        aria-valuenow={spent.toNumber()}
        className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div className={cx("h-full rounded-full", pct >= 100 ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-brand-600")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Tarjeta «Modo dueño único» de Administración. Formulario propio, separado de «Organización y límites». */
export function SoleOwnerCard({ settings, manage }: { settings: SoleOwnerSettings; manage: boolean }) {
  const state = soleOwnerState(settings);
  const roleBlocked = settings.enabled && settings.memberCount === 1 && settings.soleOwner && !settings.effective;
  const statusLine = (
    // Texto estático: sin región viva (los lectores de pantalla no deben anunciarlo al cargar).
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      <Badge dot tone={state.tone}>{state.badge}</Badge>
      <p className="text-sm/5 text-slate-700">{state.text}</p>
    </div>
  );
  const notices = (
    <>
      {settings.memberCount > 1 ? (
        <Notice tone="yellow" title="El modo dueño único no se aplica">
          La organización tiene {settings.memberCount} miembros. Todas las aprobaciones las decide una persona. Si vuelve a quedar un solo miembro, el ajuste se aplicará de nuevo.
        </Notice>
      ) : null}
      {roleBlocked ? <Notice>Tu rol no puede aprobar; el modo no tiene efecto.</Notice> : null}
    </>
  );
  const cap = settings.switches.spendCapCop;

  if (!manage) {
    const yesNo = (v: boolean) => (v ? "Sí" : "No");
    return (
      <Card title="Modo dueño único" icon={UserCheck}>
        <div className="flex flex-col gap-4">
          <Notice>Solo propietarios y administradores pueden cambiar esta configuración.</Notice>
          {statusLine}
          {notices}
          <DescriptionList items={[
            { term: "Modo dueño único", value: state.short },
            { term: "Ofertas y borradores", value: yesNo(settings.switches.autoApproveOffers) },
            { term: "Publicar páginas", value: yesNo(settings.switches.autoPublish) },
            { term: "Enviar mensajes", value: yesNo(settings.switches.autoSend) },
            { term: "Gastar dinero", value: yesNo(settings.switches.autoSpend) },
            { term: "Tope de gasto automático", value: cap === null ? "Sin tope (sin gasto automático)" : formatMoney(cap, "COP") },
            { term: "Gastado este mes", value: settings.spentThisMonthCop === null ? "Desconocido" : formatMoney(settings.spentThisMonthCop, "COP") },
          ]} />
        </div>
      </Card>
    );
  }

  return (
    <Card title="Modo dueño único" icon={UserCheck}>
      <ActionForm action={updateSoleOwnerSettingsAction} className="group/som flex flex-col gap-6">
        {statusLine}
        {notices}
        <CheckboxField
          name="soleOwnerMode"
          label="Activar modo dueño único"
          hint="Si eres el único miembro, la regla del dueño (sole-owner:v1) aprueba en tu nombre las acciones que actives abajo. Todo queda en Aprobaciones y en la auditoría. Los agentes nunca aprueban."
          defaultChecked={settings.enabled}
        />
        {/* Con el principal apagado solo se atenúa: los campos siguen enviándose. */}
        <div className="transition-opacity group-has-[input[name=soleOwnerMode][type=checkbox]:not(:checked)]/som:opacity-50">
          <FormSection
            title="Qué se aprueba automáticamente"
            description="Lo que dejes apagado sigue pidiendo tu aprobación en Aprobaciones. Reembolsos y cambios de condiciones nunca se aprueban solos."
            columns={1}
          >
            <CheckboxField name="soleOwnerAutoApproveOffers" label="Ofertas y borradores de contenido" hint="Aprobar ofertas y cambios de precio de ofertas publicadas." defaultChecked={settings.switches.autoApproveOffers} />
            <CheckboxField
              name="soleOwnerAutoPublish"
              label="Publicar páginas"
              hint="Solo actúa si «Exigir aprobación para publicar» está activado; si no, ya se publica directamente. Se siguen comprobando las reglas de publicación (política de privacidad, etc.)."
              defaultChecked={settings.switches.autoPublish}
            />
            <CheckboxField name="soleOwnerAutoSend" label="Enviar mensajes (email o WhatsApp)" hint="Solo a contactos con consentimiento registrado." defaultChecked={settings.switches.autoSend} />
            <CheckboxField name="soleOwnerAutoSpend" label="Gastar dinero (anuncios)" hint="Solo en COP y hasta el tope mensual. Sin tope, no se gasta nada automáticamente." defaultChecked={settings.switches.autoSpend} />
            <TextField
              name="soleOwnerSpendCapCop"
              label="Tope de gasto automático al mes (COP)"
              type="number"
              step="0.01"
              min={0}
              inputMode="decimal"
              defaultValue={cap?.toString() ?? ""}
              hint="Vacío = sin tope = sin gasto automático. Por encima del tope, la solicitud queda pendiente. El presupuesto de IA en USD se controla aparte, en Límites de IA."
            />
            <SpentThisMonth settings={settings} />
          </FormSection>
        </div>
        <Notice>{SEND_SPEND_NOTICE}</Notice>
        <FormActions><SubmitButton pendingText="Guardando…">Guardar modo</SubmitButton></FormActions>
      </ActionForm>
    </Card>
  );
}
