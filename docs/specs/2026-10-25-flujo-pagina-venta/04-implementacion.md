# 04 · Implementación: flujo «Crear página de venta con IA»

Fecha: 2026-10-25. Base: `01-especificacion.md`, `02-arquitectura.md` y `03-diseno-ux.md`. No había `05-qa.md` previo.

## 1. Archivos cambiados y por qué

### Base de datos (migración autorizada, solo aditiva, aplicada en el clúster del puerto 5433)
- `prisma/schema.prisma`: modelo `SalesPageFlow` y enum `SalesPageFlowStatus`, con relaciones inversas en Organization, Product, Offer y SalesPage.
- `prisma/migrations/20261025120000_sales_page_flow/migration.sql` y `down.sql`: crean la tabla, los dos índices y las 4 claves foráneas. `down.sql` las deshace.
- `src/server/db.ts`: en desarrollo, el cliente guardado en `globalThis` se recrea si `prisma generate` cambió el conjunto de modelos. Ver la desviación 11.

### Servidor
- `src/server/modules/sales-page-flow/steps.ts` (nuevo): esquema Zod de los 5 pasos, `initialSteps`, `getStep`, `setStep` y `nextPendingStep`.
- `src/server/modules/sales-page-flow/messages.ts` (nuevo): textos de los pasos y `TIMEOUT_MESSAGE`.
- `src/server/modules/sales-page-flow/service.ts` (nuevo): la máquina de estados.
  - Acciones de persona: `startSalesPageFlow` (con bloqueo consultivo, un flujo activo por producto), `approveFlowOffer` (solo USER con `approvals:decide`), `resumeSalesPageFlow` y `cancelSalesPageFlow`.
  - Consultas: `getSalesPageFlow`, `listSalesPageFlows` y `findActiveSalesPageFlow`.
  - Ejecución: `runSalesPageFlowStep` es el job; reclama el flujo con un `updateMany` condicional sobre QUEUED. Los pasos son oferta → aprobación → diseño → redacción → revisión.
  - Enganches de aprobación: `afterApprovalDecision` y `resumeFlowsForOffer`.
- `src/server/modules/agents/definitions/page-design.ts` y `claims-review.ts` (nuevos): agentes diseñador de página y revisor de afirmaciones. El revisor tiene además una pasada determinista (`deterministicReviewWarnings`). `shared.ts`, `registry.ts` y `types.ts` los registran.
- `src/server/modules/sales-pages/content.ts`: añade `reviewWarnings` (máx. 10) al contenido de la sección.
- `src/server/modules/sales-pages/service.ts`: añade `applyReviewWarnings`, que audita como `sales_page.review`. Una edición humana borra los avisos; una edición SYSTEM los conserva.
- `src/server/modules/sales-pages/templates.ts`: plantillas por tipo de producto para el diseñador.
- `src/server/modules/offers/service.ts`: `createOfferInTx`, `draftOfferVersionWithAgent`, `findFlowOfferState`, `offerApprovalSnapshot` y `offerFacts`, para que el flujo cree y versione la oferta en su transacción.
- `src/server/modules/approvals/service.ts`: devuelve lo necesario para reanudar el flujo tras decidir.
- `src/server/modules/jobs/registry.ts`:
  - nuevo job `sales-page.flow`;
  - `funnel.copywrite` guarda notas estructuradas (`CopywriteNote` con `code: "missing_approved_offer" | "policy"`).
- `src/server/modules/jobs/results.ts` (nuevo, función pura): `describeJobResult` traduce los resultados a recuentos y líneas legibles. Las notas antiguas en texto siguen funcionando.
- `src/server/modules/jobs/service.ts`: `latestJobFor` y `activeJobForFlow`.
- `src/server/modules/funnels/service.ts`: `getFunnel` incluye `offer.currentVersionId` de cada página, para `salesPageCopyBlocker`.

### Interfaz
- `src/components/ui.tsx`: `StepList` (indicador con icono y texto por estado) y `JobResultSummary` (densidades `comfortable` y `compact`).
- `src/components/auto-refresh.tsx` (nuevo, cliente): `router.refresh()` cada 3 s mientras el flujo está activo y la pestaña visible.
- `src/lib/labels.ts`: etiquetas `salesPageFlowStatus`, `salesPageFlowStep` y `salesPageFlowStepStatus`.
- `src/app/(app)/productos/[id]/pagina-ia/actions.ts` (nuevo): Server Actions para iniciar, aprobar, reanudar y cancelar.
- `src/app/(app)/productos/[id]/pagina-ia/start-button.tsx` (nuevo): «Crear página de venta con IA», o «Ver el flujo en curso» si ya hay uno.
- `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` (nuevo): pantalla del flujo con cabecera, panel por estado, tarjeta de decisión, «Progreso» con `StepList` y «Detalles».
- `src/app/(app)/productos/[id]/page.tsx`: botón en la cabecera. Requiere `data:write` y `ai:run`, y el producto no puede estar archivado.
- `src/app/(app)/aprobaciones/actions.ts`: tras aprobar, reanuda el flujo vinculado. Si falla, la aprobación queda hecha y el mensaje dice cómo reanudar.
- `src/app/(app)/paginas/[id]/page.tsx`: cada sección muestra una insignia «N avisos» y un `Notice` «Revisa estas afirmaciones». Se abre la primera sección con avisos, y la página tiene un aviso general.
- `src/app/(app)/embudos/[id]/page.tsx`: tarjeta «Redacción con IA» (§5.3).
  - Una nota `missing_approved_offer` lleva las acciones «Crear página de venta con IA» y «Crear oferta».
  - Si hubo IA simulada, se muestra un aviso.
- `src/app/(app)/tareas/page.tsx`: resultado legible para `funnel.copywrite` y `sales-page.flow`, con enlaces «Ver embudo» y «Ver el flujo». El resto de tipos sigue con el JSON truncado.
- `src/app/globals.css`: `.table-scroll { position: relative; }` corrige D-4.

### Pruebas (solo proveedor simulado o proveedores falsos; ninguna llamada real a DeepSeek)
- `tests/sales-page-flow.test.ts` (nuevo, 11 pruebas): pasos y mensajes, un único flujo activo, lector sin permiso, producto archivado, aislamiento por organización (CA-22), CA-5, CA-8, CA-9, CA-20 (fallo AUTH, precios y reanudación), oferta con garantía, cancelación y timeout.
- `tests/jobs.test.ts`:
  - de extremo a extremo con el job (CA-4, CA-6, CA-10, CA-12 y CA-21);
  - notas estructuradas del embudo.
- `tests/agents.test.ts`: 7 pruebas del diseñador y del revisor (CA-14 y CA-15).
- `tests/sales-pages.test.ts`: CA-16 (avisos, borrado al editar y auditoría).
- `tests/job-results.test.ts` (nuevo, 4 pruebas): `describeJobResult`, con formatos antiguos y desconocidos.
- `tests/ai.test.ts`: título de una prueba renombrado (ver la desviación 7).

### Documentación
- `docs/DATA_MODEL.md`: SalesPageFlow, el enum, `reviewWarnings` y los recuentos de Cascade y SetNull (65 y 40).
- `docs/CHANGELOG.md`: entrada del 2026-10-25 bajo «[Sin publicar]».

## 2. Desviaciones del diseño y de la arquitectura

1. **Firma de los chequeos.** El `check` de las definiciones de agente se llama `(output, input)`, que es la firma real del runner; la arquitectura proponía otro orden.
2. **`promptVersion`.** Es el número `1`, como en el resto de agentes, no una cadena.
3. **Esquema del diseñador.** Su salida tolera campos de más; el servicio valida y recorta lo que usa.
4. **`activeJobForFlow`.** Sustituye a `hasActiveJobFor`. Busca por `Job.payload.flowId` con `organizationId`, `type` y `take: 1`, que es la sustitución decidida por el coordinador.
5. **Migración.** Se generó con `prisma migrate diff` y se aplicó con `migrate deploy` en el puerto 5433. `prisma generate` funcionó.
6. **Proveedor simulado.** Si la oferta registra garantía o bonos, el simulado también activa las secciones GUARANTEE y BONUSES.
7. **`tests/ai.test.ts`.** Una prueba cambió de título para reflejar el nuevo comportamiento. No se quitó ninguna aserción.
8. **`productId` en `FlowJobResult`.** Añadido para que `/tareas` enlace al flujo (decisión del coordinador).
9. **«Detalles».** Usa un `dl` propio en vez de `DescriptionList`, para el apilado en una columna dentro de la columna lateral de 20rem.
10. **Tarjeta de decisión.** Tiene dos avisos más:
    - «Oferta aprobada», cuando ya se aprobó por otra vía;
    - «Sin solicitud de aprobación pendiente».
11. **`src/server/db.ts` (no previsto).** El `npm run dev` en marcha conservaba en `globalThis` el cliente de Prisma anterior a la migración, y las pantallas nuevas daban 500 con «Cannot read properties of undefined (reading 'findFirst')». Como no se puede reiniciar el servidor, el cliente guardado ahora va acompañado de la lista de `Prisma.ModelName`. Si cambia, se desconecta el anterior y se crea otro. Solo actúa fuera de producción.
12. **D-4.** La causa no era la falta de `min-w-0`: `main` ya lo tiene. Eran los `span.sr-only` (`position: absolute`) de la tabla, «Acciones», «Subir» y «Bajar». Al no haber un ancestro posicionado, se colocaban respecto al documento y escapaban del recorte de `.table-scroll`. Se corrige con `position: relative` en `.table-scroll`, lo que beneficia a todas las tablas. Medido a 390 px: `scrollWidth` pasa de 670 a 390.
13. **Embudo, nota `missing_approved_offer`.** Las acciones se muestran solo en la primera nota de ese tipo. Todas resuelven lo mismo (el producto del embudo), y repetirlas en cada página omitida sería ruido.
14. **Botones dentro de `Notice`.** `Notice` subraya todos los `a` (`[&_a]:underline`), así que «Abrir la página en el editor» y «Volver al producto» llevan `no-underline!`.
15. **Mensaje del paso Diseño.** No repite «Plantilla «x»» si la justificación ya la nombra. La captura mostraba el texto duplicado con el simulado.
16. **Aprobaciones.** Un fallo al reanudar tras aprobar se registra con `console.error` y no revierte la aprobación.
17. **Sin `npm run build`.** No se ejecutó, por indicación.

## 3. Comprobaciones (salida real, resumida)

```
npm run typecheck      → next typegen ✓ · tsc --noEmit sin errores
npx eslint src tests scripts prisma → sin salida, código 0
npx vitest run         → Test Files 28 passed (28) · Tests 247 passed (247) · 40.09 s
```

Aparece el aviso `DeprecationWarning: Calling client.query() when the client is already executing a query` de `pg`. Viene de antes: lo emite también `tests/funnels.test.ts`, que no cambió, y ya figura en `docs/TESTING.md`, `docs/ARCHITECTURE.md` y `docs/specs/2026-10-24-productos/05-qa.md`.

### Comprobación visual (`capturas-dev/`, escritorio 1440 px y móvil 390 px)
- Rutas capturadas:
  - flujo esperando aprobación;
  - flujo completado;
  - embudo con nota «sin oferta aprobada» y aviso de simulación;
  - `/tareas`;
  - editor de la página creada;
  - ficha del producto.
- Resultado del script: «sin errores».
- Desbordamiento a 390 px, medido con un script de Playwright: `scrollWidth = 390` en todas las rutas. Las tablas y las pestañas desplazan dentro de su contenedor.
- **Datos de las capturas.** Se crearon con `.local/smoke-flujo-pagina.mts` en la organización de demostración: 3 productos «Prueba flujo IA — …», sus ofertas, páginas y embudo, y 3 tareas ya terminadas.
  - Todo se generó con `AI_DEFAULT_PROVIDER=mock` en el propio proceso.
  - No se encoló ningún job: el worker de desarrollo usa un proveedor real. Se comprobó que no quedó ninguna tarea `sales-page.flow` ni `funnel.copywrite` pendiente.
  - Para borrarlos, ejecuta el mismo script con `--limpiar`.
  - No hay capturas del editor con avisos del revisor: la revisión simulada no encontró afirmaciones. CA-16 está cubierto por las pruebas.

## 4. Qué debe revisar QA con más cuidado

1. **Concurrencia.**
   - Doble clic o dos pestañas en «Crear página de venta con IA»: el bloqueo consultivo debe dejar un solo flujo activo.
   - Re-ejecución del job: el `updateMany` condicional sobre QUEUED y la creación de la página con `salesPageId: null` no deben duplicar la página (CA-12).
2. **Aprobación solo humana.**
   - El job (SYSTEM) nunca llama a `decideApproval`.
   - `approveFlowOffer` rechaza a SYSTEM y a roles sin `approvals:decide`.
   - Aprobar desde `/aprobaciones` también reanuda el flujo.
3. **Contexto SYSTEM en el job.** Los pasos usan los permisos del creador y filtran por `organizationId`.
4. **Notas antiguas.** Las notas en texto de `funnel.copywrite` deben seguir mostrándose en gris en `/tareas` y en el embudo.
5. **Diseños a 390 px.** Revisa:
   - la tarjeta de decisión, con botones a ancho completo;
   - la `StepList` con «Ver ejecución»;
   - la tarjeta «Redacción con IA» con sus dos botones;
   - el efecto global de `.table-scroll { position: relative }` en el resto de tablas.
6. **Refresco automático.** Debe parar al llegar a SUCCEEDED, FAILED o CANCELLED, y no refrescar con la pestaña oculta.
7. **`src/server/db.ts`.** El cambio debe ser inocuo en pruebas y en producción.
8. **Procesos en marcha.** El `npm run worker` en marcha arrancó antes de este cambio y no conoce `sales-page.flow`. Hay que reiniciarlo (lo hace una persona) antes de probar el flujo de extremo a extremo con el worker real. Ten en cuenta que ese worker usa un proveedor real con coste.

## 5. Correcciones tras QA (`05-qa.md`)

### D-1 (media): una cancelación durante un paso en curso se perdía. Corregido.
Cambios en `src/server/modules/sales-page-flow/service.ts`:
- **Escrituras de `runSalesPageFlowStep`.** Pasan de `update` a `updateMany` con `where { id, organizationId, status: "RUNNING" }` y se comprueba `count`. Afecta a:
  - `save`: marcar el paso en curso y guardar el resultado o WAITING_APPROVAL;
  - `fail`: la auditoría `sales_page_flow.fail` solo se escribe si el `updateMany` cambió la fila;
  - el cierre en SUCCEEDED, con su auditoría `sales_page_flow.finish`.

  Si `count === 0`, el job no escribe nada y devuelve el flujo tal como está (CANCELLED) con la nota «El flujo se canceló o ya no estaba en curso…». El bucle también se detiene ante cualquier estado distinto de RUNNING, no solo ante CANCELLED.
- **`runDesignStep`.** Dentro de la misma transacción comprueba que el flujo sigue en RUNNING antes de crear la página. El `updateMany` final añade `status: "RUNNING"` a la condición `salesPageId: null`. En ambos casos lanza un `PolicyError`, la transacción se revierte y la página no llega a existir. Después, `fail` no sobrescribe el CANCELLED.
- **Otras escrituras del paso, mismo criterio.** Si el flujo ya no está en RUNNING, se revierte la transacción:
  - el enlace de la oferta en `runOfferStep`, que deshace también la oferta recién creada;
  - el guardado de avisos en `runReviewStep`, que deshace los avisos.
- **Pruebas de regresión** en `tests/sales-page-flow.test.ts`, bloque «cancelar mientras un paso está en curso (D-1 de QA)», con 3 pruebas. Todas usan un proveedor falso que llama a `cancelSalesPageFlow` mientras genera:
  1. la prueba QA 6: el paso falla con AUTH tras cancelar → CANCELLED, `error` nulo y ninguna auditoría `sales_page_flow.fail`;
  2. el diseñador termina bien (respuesta del proveedor simulado) tras cancelar → CANCELLED, `salesPageId` nulo y 0 páginas;
  3. el estratega termina tras cancelar → CANCELLED y ninguna aprobación pendiente.

  La tercera es una salvaguarda: ya pasaba antes, porque el bucle comprobaba CANCELLED entre pasos. La cancelación exacta durante `submitOfferForApproval` (el guardado de WAITING) no se puede inyectar con un proveedor; queda cubierta por la condición de `save`.

### D-4.1 (baja): separador «·» colgado en móvil. Corregido.
En `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx`, el separador lleva `max-sm:hidden`. Captura revisada: `capturas-dev/movil_productos_cmvo27p460000t4hx92i1d2co_pagina_ia_cmvo27p4q0002t4hx6s06nxcu.png`. Ahora muestra «Iniciado …» y «Actualizado …» en líneas separadas, sin «·».
D-4.2 (aviso de hidratación intermitente en `/paginas/[id]`) no se reprodujo y no se tocó.

### Conocidos, sin cambios (por decisión del coordinador)
- **D-2 (baja).** Si una persona aprueba en los milisegundos entre `submitOfferForApproval` y el guardado de WAITING_APPROVAL, `resumeFlowsForOffer` no encuentra el flujo y este se queda esperando con la oferta aprobada. Mitigación: la pantalla ofrece «Reanudar» (`canResume`).
- **D-3 (baja).** En desarrollo, `src/server/db.ts` desconecta el cliente anterior cuando cambia el conjunto de modelos, y una consulta en curso de ese cliente podría fallar. No afecta a producción.

### Comprobaciones tras las correcciones (salida real)
```
npm run typecheck → next typegen ✓ · tsc --noEmit, código 0
npx eslint src tests scripts prisma → código 0, sin avisos
npx vitest run → Test Files 28 passed (28) · Tests 250 passed (250) · 24.43 s
```
Hay 250 pruebas: las 247 anteriores más las 3 de regresión de D-1.
