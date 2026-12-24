# Requerimiento: modo dueño único en toda la app

## Contexto

El usuario opera AI Revenue OS en solitario para construir un activo digital que venda 24/7. Las aprobaciones humanas tienen sentido en organizaciones con varios miembros o equipos. Con un solo miembro, cada aprobación es un clic que frena la automatización. Ya decidió el alcance: «Modo dueño único» (opción recomendada).

En la fase de Dropi (`docs/specs/2026-11-07-dropi-descubrir-productos`, §10) ya existe:

- una comprobación de dueño único: exactamente 1 miembro activo;
- la importación automática de ganadores;
- `startSalesPageFlow(..., opts.autoLaunch)`, que aprueba la oferta por adelantado si hay dueño único.

Reutiliza esa comprobación y no la dupliques.

## Alcance

1. **Ajuste de organización «Modo dueño único»** (migración solo aditiva).
   - Por defecto está activo si la organización tiene exactamente 1 miembro activo.
   - Se ve y se cambia en Ajustes o Cuenta.
   - Si la organización pasa a tener más de un miembro activo, el modo deja de aplicarse en tiempo de ejecución, aunque el ajuste siga marcado, y la interfaz lo explica.
2. **Aprobación automática en nombre del dueño.** Con el modo activo y un solo miembro, toda solicitud de aprobación del módulo `src/server/modules/approvals` (ofertas, páginas, contenidos, campañas, pasos de flujos…) se resuelve automáticamente como APROBADA en nombre del dueño, en la misma transacción.
   - Se audita con `metadata.autoApproved = true`, la regla aplicada y el `riskLevel`.
   - La bandeja de Aprobaciones muestra un historial «Aprobado automáticamente» y no deja nada pendiente.
3. **Controles por tipo de acción de riesgo 3.** Son interruptores dentro del modo dueño único, todos desactivados por defecto salvo el primero:
   - Aprobar ofertas y borradores de contenido automáticamente: activado por defecto.
   - Publicar páginas automáticamente.
   - Enviar mensajes (email o WhatsApp) automáticamente: solo a contactos con consentimiento registrado, como ya exige la app.
   - Gastar dinero (presupuesto de IA y de anuncios): solo hasta un **tope mensual configurable en COP**, con `Decimal`. Sin tope definido, no hay gasto automático. Por encima del tope, la acción queda pendiente de aprobación manual.

   Si un interruptor está desactivado, esa acción sigue pidiendo aprobación manual como hoy.
4. **Agentes.** Los agentes siguen sin poder aprobar por sí mismos. La aprobación automática la concede la regla del dueño, registrada como actor del sistema en nombre del dueño, nunca el modelo. Mantén las comprobaciones de `assertAgentMayPerform` y `guards`, adaptadas a esta regla.
5. **Actualizar AGENTS.md.** Cambia la regla «Las acciones de riesgo 3 exigen aprobación humana» por una redacción que refleje el modo dueño único:
   - En una organización con un solo miembro y el modo activo, la aprobación la concede la regla del dueño, con auditoría, según los interruptores y el tope de gasto.
   - Con más de un miembro, la aprobación sigue siendo humana.

   Los agentes siguen sin aprobar, publicar, enviar ni gastar por iniciativa propia.
6. **Pruebas.** Cubren:
   - con 1 miembro se aprueba automáticamente y con 2 no;
   - cada interruptor desactivado deja la acción pendiente;
   - el tope de gasto se respeta y por encima queda pendiente;
   - la auditoría lleva `autoApproved`;
   - aislamiento multi-tenant;
   - no se desactiva ninguna prueba existente: las que asumían aprobación manual se adaptan para fijar el modo como desactivado o con 2 miembros.

## Fuera de alcance

Roles nuevos, facturación, cambios en el proveedor de pagos.

## Restricciones

La migración debe ser solo aditiva. No se lee `.env`. Textos en español.
