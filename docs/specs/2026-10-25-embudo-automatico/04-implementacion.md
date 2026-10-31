# Implementación: «Lanzar embudo» automático con agentes

Fecha: 2026-10-25. Se implementaron 01-especificacion, 02-arquitectura y 03-diseno-ux sin migraciones y sin cambios en `prisma/schema.prisma`. El tipo de embudo, el progreso y el relevo viven en el JSON `steps` de `SalesPageFlow`, que ya existía.

## Archivos cambiados

### Servidor
| Archivo | Cambio y motivo |
|---|---|
| `src/server/modules/sales-pages/templates.ts` | `MAX_FUNNEL_STEPS = 3` y `funnelTemplateKeySchema`, una lista cerrada de claves de `FUNNEL_TEMPLATES`. |
| `src/server/modules/sales-page-flow/steps.ts` | `requestedBy: "user"` (opcional) en el paso. `initialSteps({ funnelTemplate, funnelTemplateName })` deja `funnel` en PENDING con `value` y el mensaje «Tipo elegido por una persona: «…».». Sin argumentos se comporta igual que antes. |
| `src/server/modules/sales-page-flow/budget.ts` (nuevo) | `SALES_PAGE_FLOW_TIMEOUT_MS` (900 s), `RELAY_MARGIN_MS` (60 s), `agentWorstCaseMs`, `stepWorstCaseMs` y `shouldRelay`. Son funciones puras. |
| `src/server/modules/agents/definitions/funnel-plan.ts` | v2, con la entrada `requestedTemplate`. `mock`, `normalize` y `check` imponen el tipo elegido en código, de modo que se aplica también con instrucciones antiguas activas. |
| `src/server/modules/agents/definitions/page-design.ts` | v5. Se puede elegir `gracias` mediante `allowedTemplates`, con la entrada `funnelStep`. Reglas de la página THANK_YOU: sin LEAD_FORM ni PRICING, CTA solo con `nextKind` y HERO siempre activo, aplicadas en `mock`, `normalize` y `check`. |
| `src/server/modules/funnels/service.ts` | `insertFunnelFromTemplate(..., layouts: FunnelLayouts)` aplica la disposición de cada página. Falla si el número de disposiciones no coincide con el de pasos. Audita `designedPages`. |
| `src/server/modules/sales-page-flow/service.ts` | **Inicio:** `funnelTemplate` opcional; devuelve `productId`; la auditoría lleva el tipo. **Paso funnel:** pasa `requestedTemplate`, no borra `value` y el mensaje dice «elegido por ti» o «No es el tipo recomendado…». **Diseño:** una ejecución por página y en serie; si falla una, no se crea nada (error «Título: motivo»). **Redacción y revisión:** «Página N de M» con `reportProgress`, que escribe solo si el flujo sigue en RUNNING. La redacción añade una nota si quedan corchetes. **Vista:** `pages`, `funnelTemplateName`, `funnelTemplateSource` y `relayed`. **Relevo:** antes de cada paso, con `budget`. |
| `src/server/modules/jobs/registry.ts` | El job `sales-page.flow` usa `SALES_PAGE_FLOW_TIMEOUT_MS` y pasa `budget` al flujo. |
| `src/lib/labels.ts` | `productTypeInSentence` («digital», «físico», «de servicio»). |

### Interfaz
| Archivo | Cambio |
|---|---|
| `src/app/(app)/embudos/nuevo/agents-launch.tsx` (nuevo) | Camino de IA (§4.2 a §4.5): tarjetas de tipo con insignia y número de páginas, la opción «Que la IA recomiende el tipo», «Qué harán los agentes», las líneas de oferta y de coste, «Lanzar con IA» y el aviso de flujo en curso. |
| `src/app/(app)/embudos/nuevo/page.tsx` | `TabNav` «Cómo crear el embudo», con IA por defecto si hay `data:write` y `ai:run`. `?modo=manual` muestra el formulario de siempre, que enlaza al camino de IA. |
| `src/app/(app)/productos/[id]/pagina-ia/actions.ts` | Usa el `productId` que devuelve el servicio, revalida `/embudos` y redirige con `?existente=1` si el flujo ya existía. |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | Aviso `?existente=1`. Título «Página de venta con IA» en los flujos antiguos. «Página N de M» en el aviso RUNNING y en la región viva. Texto de relevo cuando está en QUEUED. Nota de «Reanudar» en los fallos de diseño y de redacción. Subtítulo de `DecisionCard`. Fila «Tipo de embudo». Aviso de éxito con una sola acción. Tarjeta «Páginas del embudo» con «Editar» y «Vista completa ↗». |
| `src/components/ui.tsx` (`StepList`) | **D-7:** en móvil, «Ver ejecución» va debajo del mensaje. **D-8:** la línea de unión solo es verde si este paso y todos los anteriores están terminados. Solo lo usa la pantalla del flujo. |

### Pruebas y documentación
- `tests/sales-page-flow.test.ts`: +10 casos.
  - Tipo elegido de principio a fin, con 3 páginas y 3 diseños por plantilla, gracias sin formulario ni precio, sin corchetes, sin `ctaUrl` http y sin campañas.
  - Tipo inválido, VIEWER, y flujo activo con otro tipo.
  - Tipo no recomendado, y regresión sin tipo elegido.
  - Fallo en la 2.ª página con reanudación.
  - Límite por hora (R-3), «Página N de M» en diseño, redacción y revisión, y cancelación en la 2.ª página.
  - Relevo con reloj, y las funciones puras de presupuesto.
  - Se ajustó `toEqual` del caso existente a `productId`.
- `tests/ai.test.ts`: +3 casos (variantes con esquema y reglas, recomendador con tipo elegido, reglas de gracias). `tests/agents.test.ts`: +1 caso (`gracias` permitida). `tests/jobs.test.ts`: +1 caso (`timeoutMs`).
- `docs/ARCHITECTURE.md` (§5: versiones de instrucciones; §6: relevo) y `docs/CHANGELOG.md`.

## Desviaciones del diseño o de la arquitectura
1. **`productTypeInSentence` en `labels.ts`.** Se usa en lugar de `label("productType").toLowerCase()`: «un producto de servicio» suena mejor que «un producto servicio».
2. **Inicio del presupuesto de tiempo.** El registro de tareas usa `new Date()` al empezar el manejador, no `now`, porque `now` es la hora en que se reclamó el lote y no la del inicio de esta tarea. Se ejecuta en el worker, no durante el renderizado.
3. **Aviso de producto archivado en `/embudos/nuevo`.** No se añadió, porque no se puede alcanzar: `listProductOptions` excluye los archivados. El servicio sigue rechazándolos (prueba existente).
4. **Nombre de la oferta aprobada.** Sale de `findFlowOfferState`, que ya existía.
5. **`FlowPageView.funnelStep` empieza en 0**, igual que `SalesPage.funnelStep`. La interfaz numera con el índice + 1.
6. **Flujos antiguos de una sola página.** Siguen usando `assertStillRunning`: no tienen «Página N de M».
7. **Relevo visible.** Se añadió `relayed` a la vista. Al relevar se guarda la nota en el `message` del paso siguiente, y se borra cuando ese paso empieza. Con eso, el texto de QUEUED de §5.2 distingue un relevo de una reanudación, que también tiene pasos completados.
8. **Subtítulo de `DecisionCard`.** En los flujos antiguos de una sola página se mantiene «La página solo se redacta…»; en los demás se usa el texto nuevo.
9. **Fila «Tipo de embudo».** Se oculta en los flujos antiguos de una sola página, donde siempre sería «—».

## Comprobaciones (salida real)
`npm run typecheck && npx eslint src tests scripts prisma && npx vitest run`, código de salida 0:
- `next typegen && tsc --noEmit`: «✓ Types generated successfully», sin errores.
- ESLint: sin errores ni avisos.
- Vitest: **Test Files 30 passed (30), Tests 302 passed (302)**, en 48,8 s. Antes había 286; el aumento corresponde a los casos nuevos. Hay 6 avisos `DeprecationWarning` de `pg` («client.query() when the client is already executing a query»), que ya existían y no se deben a este cambio.

**Base de datos de pruebas.** El clúster del proyecto (puerto 5433) estaba detenido y lo inicié con `npm run db:start`. No se tocó el 5432.

**Servidor de desarrollo.** No respondía en el puerto 3000; lo inicié en segundo plano con `npm run dev` y sigue en marcha.

## Capturas (`capturas-dev/`, sin errores de JS ni HTTP)
- `escritorio_embudos_nuevo_producto_…png` y su versión `movil_`: camino de IA por defecto, con la primera recomendada marcada.
- `escritorio_…_modo_manual.png`: formulario manual con la pestaña y el enlace a los agentes.
- `escritorio_productos_…_existente_1.png`: aviso de flujo existente y `DecisionCard`, en un flujo antiguo que está en aprobación.
- `escritorio_` y `movil_productos_…cmvo27pfu…png`: flujo antiguo completado, con el título «Página de venta con IA», el aviso de éxito de siempre y D-7 en móvil.

**Sin captura:** el aviso de un embudo terminado con la tarjeta «Páginas del embudo», y el texto «Página N de M» en ejecución. La base de desarrollo no tiene ningún flujo de embudo de varias páginas. Para crearlo habría que ejecutar el flujo con el proveedor configurado en `.env`, que podría ser de pago (DeepSeek), y no lo hice.

## Qué debe revisar QA con más cuidado
1. **De principio a fin con el worker y el proveedor simulado, sobre datos TEST.** Lanzar «Captación → Venta → Gracias», aprobar y comprobar:
   - la tarjeta «Páginas del embudo»;
   - «Vista completa» de cada página;
   - «Página N de M» mientras trabaja, en escritorio y a 390 px.
2. **Relevo real.** Solo se probó con un reloj inyectado. Comprobar que la tarea de relevo se recoge y que «En cola» muestra el texto de relevo.
3. **Reanudar después de un fallo en el diseño.** Se repiten los diseños de todas las páginas, que consumen ejecuciones del límite por hora. El mensaje de error lleva el nombre de la página.
4. **Organizaciones con instrucciones antiguas activas** (recomendador v1, diseñador v4). Las reglas se imponen en `normalize` y `check`; revisar con un proveedor real que la salida no se rechace en bucle.
5. **D-7 y D-8 en `StepList`.** El enlace se renderiza dos veces y uno se oculta con CSS según el ancho. Confirmar con un lector de pantalla que solo se anuncia uno.
6. **Corchetes con un proveedor real.** El simulado no deja ninguno. Con un proveedor real, la nota «K secciones conservan texto de guía…» debería aparecer si quedan.
