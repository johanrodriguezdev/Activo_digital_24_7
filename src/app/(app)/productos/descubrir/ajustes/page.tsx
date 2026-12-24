import type { Metadata } from "next";
import { CalendarClock, Lock, Plug, PlugZap, ShieldCheck, SlidersHorizontal, Unplug, UserRound } from "lucide-react";
import { ActionForm, CheckboxField, Disclosure, FormActions, FormSection, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Card, DescriptionList, ICON_STROKE, LinkButton, Notice, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { getConnectionStatus } from "@/server/modules/catalog/connection";
import { getScoutSettings } from "@/server/modules/catalog/settings";
import { can } from "@/server/permissions";
import { requireTenant } from "@/server/tenancy";
import { connectDropiAction, disconnectDropiAction, testDropiAction, updateScoutSettingsAction } from "../actions";
import { AUTH_HEADER_LABEL } from "../labels";
import { AssumptionTag, ConnectionChip, UnknownValue, type ConnectionView } from "../parts";

export const metadata: Metadata = { title: "Ajustes de Descubrir" };

const HEADER_OPTIONS = [
  { value: "INTEGRATION_KEY", label: AUTH_HEADER_LABEL.INTEGRATION_KEY },
  { value: "BEARER", label: AUTH_HEADER_LABEL.BEARER },
];

export default async function DiscoverSettingsPage() {
  const tenant = await requireTenant();
  const [connection, settings] = await Promise.all([getConnectionStatus(tenant), getScoutSettings(tenant)]);
  const canManage = can(tenant, "settings:manage") && tenant.actorType === "USER";
  const canSchedule = can(tenant, "jobs:manage");
  const asText = (value: { toFixed(n: number): string } | null) => (value === null ? "" : value.toFixed(2).replace(/\.00$/, ""));

  return (
    <>
      <PageHeader
        back={{ href: "/productos/descubrir", label: "Descubrir" }}
        title="Ajustes de Descubrir"
        description="Conexión con Dropi, supuestos de margen e importación automática."
      />
      <div className="flex max-w-3xl flex-col gap-6">
        {!connection.encryptionReady ? (
          <Notice tone="red" title="Falta configurar la clave de cifrado del servidor">
            Falta <code>APP_ENCRYPTION_KEY</code>: un administrador del servidor debe definirla (32 bytes aleatorios en base64) y reiniciar la aplicación. Hasta entonces no se puede conectar Dropi.
          </Notice>
        ) : null}

        <Card title="Conexión con Dropi" icon={Plug} description="Solo lectura del catálogo con el token de integración de tu tienda. Nunca con tu usuario ni tu contraseña.">
          <div className="mb-5">
            <ConnectionChip connection={connection} showHeader />
          </div>
          {canManage ? <ConnectionControls connection={connection} /> : (
            <p className="text-[13px]/5 text-slate-500">Solo un propietario o administrador puede conectar, probar o desconectar Dropi.</p>
          )}
          <ul className="mt-5 flex flex-col gap-1.5 border-t border-slate-200/80 pt-4 text-xs/5 text-slate-500">
            <li className="flex items-start gap-1.5">
              <ShieldCheck aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={ICON_STROKE} />
              Solo lectura: la app nunca crea pedidos, pagos ni cambios en Dropi.
            </li>
            <li className="flex items-start gap-1.5">
              <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={ICON_STROKE} />
              El token se guarda cifrado. Si se pierde la clave de cifrado del servidor, tendrás que volver a conectar.
            </li>
          </ul>
        </Card>

        <Card title="Análisis e importación" icon={SlidersHorizontal}>
          {canManage ? (
            <ActionForm action={updateScoutSettingsAction} className="flex flex-col gap-6">
              <FormSection
                id="supuestos"
                title="Supuestos de margen"
                columns={1}
                description={<>Valores de tu operación, no datos de Dropi. Sin ellos, el margen es «desconocido» y no suma puntos. <AssumptionTag /></>}
              >
                <p className="rounded-lg border border-slate-200/70 bg-slate-50 px-3 py-2 text-[13px]/5 text-slate-700">
                  Margen estimado = precio sugerido − costo − envío − (tasa de devolución × costo por devolución)
                </p>
                <TextField name="shippingCost" label="Envío por pedido (COP)" type="number" min={0} step={1} inputMode="numeric" defaultValue={asText(settings.shippingCost)} hint="Supuesto. Déjalo vacío si no lo sabes: el margen será «desconocido»." />
                <TextField name="returnRatePct" label="Tasa de devolución (%)" type="number" min={0} max={100} step={0.01} inputMode="decimal" defaultValue={asText(settings.returnRatePct)} hint="Supuesto. Porcentaje de pedidos contra entrega que se devuelven, de 0 a 100." />
                <TextField name="returnCost" label="Costo por devolución (COP)" type="number" min={0} step={1} inputMode="numeric" defaultValue={asText(settings.returnCost)} hint="Supuesto. Lo que te cuesta cada pedido devuelto." />
              </FormSection>
              <FormSection id="importacion-automatica" title="Importación automática" columns={1} description="Solo con un único miembro en la organización. Todo queda en borrador.">
                <MembersNotice memberCount={settings.memberCount} />
                <CheckboxField
                  name="autoImportWinners"
                  label="Importar automáticamente los ganadores"
                  defaultChecked={settings.autoImportWinners}
                  hint="Tras cada «Analizar con IA», los candidatos Ganador que cumplan las reglas se importan como producto en borrador."
                />
                <CheckboxField
                  name="autoLaunchFunnel"
                  label="Lanzar “Crear embudo con IA” tras importar"
                  defaultChecked={settings.autoLaunchFunnel}
                  hint="Todo queda en borrador: no se publica ni se envía nada. Usa ejecuciones de IA de tu presupuesto. Solo actúa si la importación automática está activada."
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <TextField name="minScoreForAutoImport" label="Puntuación mínima" type="number" min={0} max={100} step={1} defaultValue={settings.minScoreForAutoImport} hint="De 0 a 100. Por defecto, 70." />
                  <TextField name="maxAutoImportsPerRun" label="Máximo por ejecución" type="number" min={1} max={20} step={1} defaultValue={settings.maxAutoImportsPerRun} hint="De 1 a 20. Por defecto, 5." />
                </div>
                <NeverImported />
              </FormSection>
              <FormActions hint="Los cambios quedan registrados en la auditoría.">
                <SubmitButton variant={connection.connected ? "primary" : "secondary"}>Guardar ajustes</SubmitButton>
              </FormActions>
            </ActionForm>
          ) : (
            <ReadOnlySettings settings={settings} />
          )}
        </Card>

        {canSchedule ? (
          <Card
            title="Programar"
            icon={CalendarClock}
            description="Trae candidatos de Dropi cada semana desde Tareas. La programación usa la fuente Dropi y los filtros por defecto."
            actions={<LinkButton variant="secondary" href="/tareas">Ir a Tareas</LinkButton>}
          >
            <p className="text-[13px]/5 text-slate-500">En «Nueva programación», elige «Traer candidatos de Dropi» y «Cada semana».</p>
          </Card>
        ) : null}
      </div>
    </>
  );
}

function ConnectionControls({ connection }: { connection: ConnectionView }) {
  const disabled = !connection.encryptionReady;
  const tokenForm = (submitLabel: string, primary: boolean) => (
    <ActionForm action={connectDropiAction} className="mt-4 flex flex-col gap-4">
      <TextField
        name="token"
        label="Token de integración"
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        required
        disabled={disabled}
        hint="Pégalo tal como te lo da Dropi. Se guarda cifrado y solo se mostrarán sus 4 últimos caracteres. Por seguridad, si hay un error no se conserva: vuelve a pegarlo."
      />
      <SelectField
        name="authHeader"
        label="Cabecera de autenticación"
        options={HEADER_OPTIONS}
        defaultValue={connection.authHeader}
        disabled={disabled}
        hint="Si la prueba devuelve «Credencial rechazada», cambia a la otra cabecera y vuelve a conectar."
      />
      <div className="flex justify-end max-sm:[&>.btn]:w-full">
        {disabled ? (
          <button type="button" disabled className="btn btn-primary">{submitLabel}</button>
        ) : (
          <SubmitButton variant={primary ? "primary" : "secondary"} pendingText="Conectando…">{submitLabel}</SubmitButton>
        )}
      </div>
    </ActionForm>
  );

  if (!connection.connected) return tokenForm("Conectar", true);
  return (
    <>
      {connection.status === "ERROR" ? (
        <div className="mb-4">
          <Notice tone="red" title="La última prueba falló">{connection.lastError ?? "desconocido"}. Comprueba el token o cambia la cabecera.</Notice>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 max-sm:[&>form]:w-full max-sm:[&_.btn]:w-full">
        <ActionForm action={testDropiAction}>
          <SubmitButton variant="secondary" pendingText="Probando…">
            <PlugZap className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            Probar conexión
          </SubmitButton>
        </ActionForm>
        <ActionForm action={disconnectDropiAction} confirmLabel="Desconectar">
          <SubmitButton variant="secondary" destructive pendingText="Desconectando…" confirm="Se borrará el token cifrado. Para volver a traer candidatos de Dropi tendrás que pegarlo de nuevo.">
            <Unplug className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            Desconectar
          </SubmitButton>
        </ActionForm>
      </div>
      <div className="mt-4">
        <Disclosure summary="Reemplazar el token">{tokenForm("Guardar token nuevo", false)}</Disclosure>
      </div>
    </>
  );
}

function MembersNotice({ memberCount }: { memberCount: number }) {
  if (memberCount > 1) {
    return (
      <Notice tone="yellow">
        Tu organización tiene {memberCount} miembros. La importación automática solo funciona con un único miembro y está en pausa; importa los candidatos a mano.
      </Notice>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-[13px]/5 text-slate-600">
      <UserRound aria-hidden className="h-4 w-4 text-slate-400" strokeWidth={ICON_STROKE} />
      Eres el único miembro: la importación automática puede actuar.
    </p>
  );
}

function NeverImported() {
  return (
    <div className="rounded-lg border border-slate-200/70 bg-slate-50 p-3">
      <p className="text-[13px]/5 font-semibold text-slate-900">Nunca se importa automáticamente</p>
      <ul className="mt-2 flex flex-col gap-1.5 text-[13px]/5 text-slate-700">
        {[
          "un candidato con margen desconocido o que no sea positivo;",
          "un candidato con algún riesgo de severidad alta, o con riesgo de salud o INVIMA, de marca o réplica o de prohibido en anuncios, de cualquier severidad;",
          "un candidato real analizado con la IA simulada;",
          "un candidato que no se analizó en esa misma ejecución, o que ya está descartado o importado.",
        ].map((text) => (
          <li key={text} className="flex items-start gap-2">
            <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReadOnlySettings({ settings }: { settings: Awaited<ReturnType<typeof getScoutSettings>> }) {
  const onOff = (value: boolean) => (value ? <Badge dot tone="green">Activado</Badge> : <Badge dot tone="gray">Desactivado</Badge>);
  const money = (value: { toString(): string } | null) =>
    value === null ? <UnknownValue reason="Supuesto sin indicar" /> : <span className="inline-flex items-center gap-2">{formatMoney(value.toString())} <AssumptionTag /></span>;
  return (
    <div className="flex flex-col gap-6">
      <DescriptionList
        items={[
          { term: "Envío por pedido", value: money(settings.shippingCost) },
          {
            term: "Tasa de devolución",
            value: settings.returnRatePct === null ? <UnknownValue reason="Supuesto sin indicar" /> : <span className="inline-flex items-center gap-2">{settings.returnRatePct.toString()} % <AssumptionTag /></span>,
          },
          { term: "Costo por devolución", value: money(settings.returnCost) },
        ]}
      />
      <MembersNotice memberCount={settings.memberCount} />
      <DescriptionList
        items={[
          { term: "Importar automáticamente los ganadores", value: onOff(settings.autoImportWinners) },
          { term: "Lanzar «Crear embudo con IA» tras importar", value: onOff(settings.autoLaunchFunnel) },
          { term: "Puntuación mínima", value: settings.minScoreForAutoImport },
          { term: "Máximo por ejecución", value: settings.maxAutoImportsPerRun },
        ]}
      />
      <p className="text-[13px]/5 text-slate-500">Solo un propietario o administrador puede cambiar estos ajustes.</p>
    </div>
  );
}
