# Especificación: flujo de agentes de producto a página de venta

Fecha: 2026-10-25 · Carpeta: `docs/specs/2026-10-25-flujo-pagina-venta/`

## 1. Requerimiento original

Resumido por el coordinador con las respuestas del usuario:

> «Flujo de agentes de la app desde el producto hasta la página de venta. Desde la ficha del producto, el botón «Crear página de venta con IA» lanza un flujo por pasos con un estado visible en tiempo real: (1) el estratega de oferta propone la oferta como borrador a partir de los datos reales del producto; (2) el flujo se PAUSA hasta que una persona apruebe la oferta con un clic, pudiendo editarla antes; se mantiene la regla actual de que el redactor solo escribe páginas de venta con una oferta aprobada; (3) un agente NUEVO, el diseñador de página, propone la plantilla, el orden y la activación de las secciones y el estilo visual (de entre las plantillas y los estilos existentes en src/server/modules/sales-pages/design.ts y templates.ts, sin HTML libre) según el tipo de producto, el origen (dropshipping, etc.) y la oferta; (4) el redactor (copywriter) escribe las secciones; (5) un agente NUEVO, el revisor, marca afirmaciones no respaldadas por los datos (testimonios, garantías, descuentos o resultados inventados) como avisos por sección que la persona ve al editar. El resultado es una página en BORRADOR, editable con el editor actual; los agentes nunca publican ni aprueban. Mostrar el progreso y los errores de cada paso (incluido «simulado» si el proveedor es mock) y reanudar el flujo tras la aprobación. Se ejecuta en segundo plano con el worker (tipo de job registrado en el catálogo, con prueba en tests/jobs.test.ts). Además, el arreglo de diagnóstico: el lanzamiento de embudos debe mostrar claramente las notas del job (p. ej. «página de venta omitida: falta una oferta aprobada») con un enlace para crear la oferta desde el producto.»

## 2. Interpretación

**Problema.** Hoy, para pasar de un producto a una página de venta redactada con IA, la persona tiene que recorrer cuatro pantallas sin guía: crear la oferta, pedir al estratega una versión, solicitar la aprobación, aprobarla en «Aprobaciones», crear la página, elegir la plantilla y el diseño, y redactarla. Si falta un paso (lo más habitual: la oferta aprobada), la redacción falla sin que la app lo diga claramente. Le ocurrió al usuario con el embudo «Almohada Cervical Ergonomica»: la página de venta no se redactó por no tener oferta, y solo lo dice un JSON truncado en `/tareas`.

**Para quién.** El emprendedor con poca experiencia técnica (PRD §2), que necesita un recorrido guiado de producto a página de venta (PRD §4, pasos 6 a 8), sin perder el control humano (PRD §3.2) ni la veracidad (RF-3, RF-4).

**Qué se construye.** Dos entregas en una iteración:

- **A. Flujo «Crear página de venta con IA».** Es una orquestación persistente de cinco pasos. Se ejecuta en el worker, se pausa en la aprobación humana de la oferta y se reanuda cuando hay una versión aprobada. Termina en una página de venta en BORRADOR.
- **B. Diagnóstico del lanzamiento de embudos.** Se muestran de forma legible el resultado y las notas del job `funnel.copywrite` en la ficha del embudo (y, legibles, en `/tareas`), con un enlace para crear la oferta o lanzar el flujo A desde el producto.

**Supuestos** (interpretación elegida ante la ambigüedad):

- **S-1. Oferta existente.** Si el producto ya tiene una oferta no archivada con versión aprobada (`currentVersionId`), los pasos 1 y 2 se marcan «Omitido: se usa la oferta aprobada «<nombre>»» y el flujo pasa directamente al diseñador. Si hay varias, se usa la aprobada más reciente. Si el producto tiene una oferta sin versión aprobada, el estratega propone una versión nueva sobre ella (`draftOfferVersionWithAgent`). Si no tiene ninguna, se crea una oferta en borrador con el nombre, el precio y la moneda del producto, y después actúa el estratega.
- **S-2. Quién aprueba.** «Aprobar con un clic» significa un botón «Aprobar oferta y continuar» en la pantalla del flujo. Llama a `decideApproval`, que sigue exigiendo `approvals:decide` (OWNER/ADMIN) y `actorType === "USER"`. Un MEMBER ve el estado «Esperando la aprobación de un propietario o administrador» y el enlace a la oferta. No se relaja ninguna regla de aprobación.
- **S-3. Editar antes de aprobar.** «Editar la oferta» lleva a `/ofertas/<id>`, donde la persona crea una versión nueva con el formulario actual. El flujo espera a que la oferta tenga una versión aprobada, sea cual sea. Si la versión pendiente se rechaza, el flujo sigue en espera y muestra la nota del rechazo. La persona puede editar y volver a solicitar la aprobación.
- **S-4. Reanudación.** El flujo se reanuda solo de dos formas: al aprobar desde la pantalla del flujo, o al aprobar desde `/aprobaciones` (en ambos casos se encola de nuevo el job, después de confirmar la transacción de la decisión). También hay un botón «Reanudar» para cuando la oferta ya está aprobada y el job no se encoló o falló.
- **S-5. Tiempo real.** «En tiempo real» se implementa con un refresco periódico (cada 3 s aprox.) de la pantalla del flujo mientras haya un paso en cola o en ejecución. No se usan WebSockets ni SSE. El refresco se detiene en los estados terminales y en la espera de aprobación.
- **S-6. Avisos del revisor.** Son informativos: no bloquean la publicación. El bloqueo ya existe y es determinista en `publishProblems`, que no se debilita. Se guardan en el contenido JSON de cada sección y se borran cuando una persona guarda esa sección, igual que hoy pasa con `agentRunId`.
- **S-7. Página creada.** Se crea una página nueva de tipo SALES, sin embudo y vinculada a la oferta aprobada. El título es «<producto> — venta» y la dirección se genera con `freeSlug`. No se modifican páginas existentes ni embudos.
- **S-8. Coordinador existente.** El flujo fijo `offer-draft` de `coordinator.ts` no se usa ni se borra en esta iteración. El nuevo flujo no puede usar `runFlow` porque necesita pausarse. Cada ejecución de agente sigue pasando por `runAgent` (límites, presupuesto, auditoría y marca de simulado).

## 3. Estado actual (comprobado en el código)

### Agentes
- `src/server/modules/agents/registry.ts`: ocho agentes de modelo. No hay diseñador de página ni revisor. `AgentKey` está en `src/server/modules/agents/types.ts`.
- `src/server/modules/agents/coordinator.ts`: flujos fijos sin pausa (`MAX_FLOW_STEPS = 4`). El flujo `offer-draft` (estratega → copywriter) no se usa en ninguna parte de la app.
- `src/server/modules/agents/guards.ts`: `findUnsupportedClaims` detecta con expresiones regulares garantía, testimonio, certificación, descuento y resultado prometido.
- `src/server/modules/agents/definitions/offers.ts`: el estratega (`offer-strategist`, sin garantías, descuentos ni bonos) y el `copywriter` (v4, con contexto de embudo y sin enlaces).

### Ofertas (`src/server/modules/offers/service.ts`)
- `createOffer`: la garantía solo la registra un USER.
- `draftOfferVersionWithAgent` (~l. 304): crea una versión nueva en borrador con el estratega y copia de la versión anterior el precio, la moneda, las condiciones y la garantía. Exige que la oferta tenga al menos una versión.
- `submitOfferForApproval`: crea una `Approval` (`OfferVersion:offer.approve`, riesgo 3).
- `applyOfferVersionDecision`: al aprobar, fija `currentVersionId`.
- `src/server/modules/approvals/service.ts`, `decideApproval`: exige `approvals:decide` y `actorType === "USER"`.

### Páginas de venta (`src/server/modules/sales-pages/`)
- `templates.ts`: hay plantillas de venta (`venta-completa`, `venta-corta`, `producto-fisico`, `en-blanco`), de captación y de gracias, con secciones activadas o desactivadas, y la función `templateSections`.
- `design.ts`: diseño de lista cerrada. Temas `claro|suave|calido|oscuro`, fuente `sans|serif`, ancho `estrecho|normal|ancho` y un acento hexadecimal validado (`designSchema`).
- `content.ts`: `storedContentSchema`, con las marcas `simulated`, `needsReview` y `agentRunId`, y `publishProblems`, que bloquea afirmaciones no respaldadas, importes distintos del aprobado, texto simulado, etc.
- `service.ts`, `generateWithCopywriter` (~l. 427): lanza `PolicyError` si la página es SALES sin oferta con versión aprobada. Otras funciones: `createSalesPage` (con `template`), `updatePageDesign`, `moveSection`, `freeSlug`. `updateSection` borra `agentRunId` y `needsReview` cuando edita una persona (~l. 294).

### Producto
- `prisma/schema.prisma`, `Product`: `type` (DIGITAL/PHYSICAL/SERVICE), `sourcing` (OWN/DROPSHIPPING/MADE_TO_ORDER/DIGITAL, nullable), `leadTimeMinDays`/`leadTimeMaxDays`, `shipsFromCountry`, `features` (FEATURE/BENEFIT) y `targetAudience`.
- Ficha `src/app/(app)/productos/[id]/page.tsx`: tiene los botones «Editar» y «Lanzar embudo» (`/embudos/nuevo?producto=<id>`). No hay ningún botón «Crear página de venta con IA».

### Jobs
- `src/server/modules/jobs/registry.ts`: catálogo cerrado con `crm.suggest-followups`, `funnel.copywrite`, `research.analyze-sources` y `system.cleanup`.
- `funnel.copywrite` omite las páginas que lanzan `PolicyError` y guarda `notes` en `result`.
- Los jobs se ejecutan con `actorType: "SYSTEM"` y el rol de quien los creó (`jobs/service.ts` ~l. 164).
- `JobStatus` no tiene ningún estado de «en espera».
- `tests/jobs.test.ts` ya tiene el caso «redacta un embudo completo con el proveedor de prueba y omite la venta sin oferta».

### Diagnóstico visible hoy
- `src/app/(app)/tareas/page.tsx` (l. 84) muestra `JSON.stringify(job.result).slice(0, 300)` tal cual, sin formato.
- `src/app/(app)/embudos/[id]/page.tsx` (l. 72-84) solo muestra «La redacción con IA está en cola…» con el parámetro `?redaccion=1`. Nunca muestra el resultado ni las notas del job.

### Tiempo real
- Ninguna página de la app se refresca sola. El único `setInterval` está en `src/components/form.tsx`, que no tiene relación con esto.

### Capturas (`capturas-antes/`)
Tomadas con la cuenta de demostración «Café en Casa (demo)». El embudo del usuario no está en esa organización, así que no se pudo capturar.
- `escritorio_productos.png`: listado de productos.
- `escritorio_embudos.png`: listado de embudos.
- `escritorio_tareas.png`: tareas sin resultados legibles. Con la lista vacía, el resultado no aparece.

## 4. Alcance

### A. Flujo «Crear página de venta con IA»

1. **Persistencia del flujo (migración aditiva y reversible; requiere autorización del usuario).**
   - Nuevo modelo `SalesPageFlow` con los campos `id`, `organizationId`, `productId`, `offerId?`, `salesPageId?`, `status`, `steps` (Json), `simulated`, `error?`, `createdById?`, `createdAt`, `updatedAt`, `finishedAt?`, y los índices `(organizationId, productId)` y `(organizationId, status)`.
   - Nuevo enum `SalesPageFlowStatus`: `QUEUED`, `RUNNING`, `WAITING_APPROVAL`, `SUCCEEDED`, `FAILED`, `CANCELLED`.
   - `steps` es una lista fija de cinco elementos `{ key, status, simulated, agentRunId?, message?, error?, startedAt?, finishedAt? }`:
     - `key` toma los valores `offer`, `approval`, `design`, `copy` y `review`.
     - `status` toma los valores `PENDING`, `RUNNING`, `WAITING`, `SUCCEEDED`, `FAILED` y `SKIPPED`.
   - `steps` se valida con Zod al leer y al escribir.
   - Las relaciones deben ser de borrado seguro: `onDelete: SetNull` para la página y la oferta, `Cascade` para la organización.
   - La migración no toca tablas existentes.

2. **Agente nuevo `page-designer` («Diseñador de página»)** en `agents/definitions/`, registrado en `AGENTS` y en `AgentKey`.
   - **Entrada:** datos del producto (`productFactsSchema` más `sourcing`, plazos de entrega y país de envío) y datos de la oferta aprobada (`offerFactsSchema`).
   - **Salida (Zod):**
     - `template`: una de las claves de plantilla de venta de `PAGE_TEMPLATES`.
     - `sections`: lista de `{ type, enabled }`, que solo puede reordenar o activar las secciones de la plantilla elegida, sin repetidas.
     - `design`: los campos de `designInputSchema`.
     - `rationale`: texto breve.
   - **Comprobaciones en `check`:**
     - Rechaza plantillas que no sean de venta y secciones ajenas a la plantilla.
     - Rechaza activar `GUARANTEE` sin garantía en la oferta, `BONUSES` sin complementos, `IMAGE` o `VIDEO` (necesitan una URL que pone una persona) y cualquier valor de diseño fuera de las listas.
     - Nunca hay HTML ni CSS.
   - **Mock determinista:** `PHYSICAL` → `producto-fisico`, `DIGITAL` → `venta-completa`, `SERVICE` → `venta-corta`. Si el producto es `DROPSHIPPING` o `MADE_TO_ORDER` se activa `TERMS` («Envío y devoluciones»). El diseño es `claro`/`sans`/`normal` con el acento por defecto.
   - `requiresApproval: true`. Sus límites siguen el patrón del resto de agentes.

3. **Agente nuevo `claims-reviewer` («Revisor de afirmaciones»)** registrado igual.
   - **Entrada:** datos del producto, datos de la oferta aprobada y el texto de las secciones activas (`type`, `title`, `body`, `items`, `ctaLabel`).
   - **Salida:** `warnings: { sectionType, excerpt, reason }[]` (máximo 10 por sección, textos acotados).
   - **Instrucción:** marcar testimonios, garantías, descuentos, certificaciones, cifras o resultados que no aparezcan en los datos.
   - **Mock determinista:** reutiliza `findUnsupportedClaims` (con `allowedClaims(offer)`) y `mismatchedAmounts` sobre cada sección. No inventa avisos.
   - **Combinación:** la salida real del modelo se une siempre con esos avisos deterministas, de modo que el modo simulado y el real nunca den menos cobertura que la regla actual.

4. **Avisos en el contenido de sección.**
   - Se añade a `storedContentSchema` el campo opcional `reviewWarnings: string[]` (por defecto `[]`, máximo 10 de 300 caracteres) y se actualiza `EMPTY_CONTENT`. Es JSON y no necesita migración.
   - `updateSection` lo vacía cuando edita una persona.
   - `publishProblems` no cambia.

5. **Servicio `src/server/modules/sales-page-flow/service.ts`.** Sigue las reglas de AGENTS.md: `TenantContext`, filtro por `organizationId`, `parseInput`, `assertCan` y `audit` en la misma transacción.
   - `startSalesPageFlow(ctx, productId)`:
     - Exige `data:write` y `ai:run`.
     - Rechaza productos archivados.
     - Si ya hay un flujo no terminal para ese producto, lo devuelve sin crear otro.
     - Crea el flujo, encola el job y audita `sales_page_flow.start`.
   - `getSalesPageFlow(ctx, flowId)` y `listSalesPageFlows(ctx, { productId })`.
   - `approveFlowOffer(ctx, flowId)`: localiza la aprobación pendiente de la última versión de la oferta del flujo, llama a `decideApproval(…, { decision: "APPROVED" })` y después encola la reanudación.
   - `resumeSalesPageFlow(ctx, flowId)`: solo procede si el estado es `WAITING_APPROVAL` o `FAILED` y la oferta tiene versión aprobada.
   - `cancelSalesPageFlow(ctx, flowId)`.
   - `resumeFlowsForOffer(ctx, offerId)`: se invoca tras `decideApproval` con resultado APPROVED de una `OfferVersion`, fuera de la transacción de la decisión.
   - `runSalesPageFlowStep(ctx, flowId, signal)` (lo usa el job). Ejecuta los pasos pendientes en orden y es idempotente: los pasos en `SUCCEEDED` o `SKIPPED` no se repiten y la página no se duplica si ya existe `salesPageId`.
     - **Paso 1, oferta:** aplica S-1. Crea la oferta si falta (actor SYSTEM, sin garantía) y ejecuta `draftOfferVersionWithAgent`.
     - **Paso 2, aprobación:** `submitOfferForApproval`. Deja el flujo en `WAITING_APPROVAL` y termina el job con éxito.
     - **Paso 3, diseño:** ejecuta `page-designer`, crea la página con `createSalesPage` (plantilla elegida y `offerId`) y aplica el orden, la activación y el diseño con las funciones existentes del servicio de páginas o equivalentes con la misma validación.
     - **Paso 4, redacción:** `generateWithCopywriter(pageId)`.
     - **Paso 5, revisión:** ejecuta `claims-reviewer` y guarda los avisos en `reviewWarnings` de cada sección.
   - Si un agente no termina en `SUCCEEDED`, el paso y el flujo quedan en `FAILED` con un mensaje legible (presupuesto agotado, tiempo agotado, política rechazada, etc.), sin detalles internos.
   - Cada paso guarda `simulated` y `agentRunId`.

6. **Job nuevo `sales-page.flow`** en `jobs/registry.ts`.
   - Payload Zod `{ flowId }`, permiso `ai:run`, `schedulable: false`, `maxAttempts: 1` y un `timeoutMs` acorde (p. ej. 600 000).
   - Llama a `runSalesPageFlowStep`. Devuelve `{ flowId, status, steps: [...], notes }`.

7. **Prueba en `tests/jobs.test.ts`**, con proveedor simulado y datos TEST. Cubre:
   - Producto sin oferta → el job deja el flujo en `WAITING_APPROVAL` con oferta creada, versión del estratega y aprobación pendiente, y sin página.
   - Aprobación por un OWNER → la reanudación encola y, al ejecutar el job, se crea la página DRAFT redactada, con secciones marcadas `simulated` y avisos deterministas cuando corresponde.
   - Un contexto SYSTEM o AGENT no puede aprobar.
   - Una segunda ejecución no duplica la página.

   Las pruebas de los dos agentes nuevos (esquemas, `check`, mock) van junto a las pruebas de agentes existentes.

8. **UI, ficha del producto** (`src/app/(app)/productos/[id]/page.tsx`).
   - Botón «Crear página de venta con IA», visible con `data:write` y `ai:run` y producto no archivado. Su Server Action (`requireTenant` → `runAction` → servicio → `revalidatePath`) redirige a la pantalla del flujo.
   - Si existe un flujo no terminal, el botón pasa a ser «Ver el flujo en curso».

9. **UI, pantalla del flujo** (ruta propuesta: `/productos/[id]/pagina-ia/[flowId]`).
   - Lista de los cinco pasos, cada uno con su estado (En cola / En ejecución / Esperando aprobación / Completado / Omitido / Fallido), la marca «Simulado» cuando procede, el mensaje o error del paso y el enlace a la ejecución del agente.
   - Refresco automático (S-5) y aviso «Necesita el proceso de trabajo en marcha» si el job sigue en cola.
   - En la espera de aprobación:
     - Un resumen de la versión propuesta (propuesta de valor, segmento, precio y moneda) con el enlace «Editar la oferta».
     - Para OWNER/ADMIN, el botón «Aprobar oferta y continuar»; para el resto, el texto de espera de S-2.
     - Si hubo rechazo, su nota.
   - Al terminar: enlace «Abrir la página en el editor» (`/paginas/<id>`) y un recordatorio de que la página está en borrador y necesita su propia solicitud de publicación.
   - Botones «Reanudar» y «Cancelar» cuando aplican.

10. **UI, editor de página** (`src/app/(app)/paginas/[id]/page.tsx`): cada sección con `reviewWarnings` muestra un aviso amarillo «Revisa estas afirmaciones», con la lista de avisos.

### B. Diagnóstico del lanzamiento de embudos

11. **Ficha del embudo** (`src/app/(app)/embudos/[id]/page.tsx`): muestra un bloque «Redacción con IA» con el último job `funnel.copywrite` de ese embudo, que se busca por `payload.funnelId` y `organizationId` desde un servicio, no desde la página.
    - Muestra el estado, los recuentos (`done`, `skipped`, `failed`, `simulated`) y cada nota en una línea legible.
    - Cuando una nota corresponde a una página de venta sin oferta aprobada, añade los enlaces «Crear página de venta con IA» (lanza el flujo A para el producto del embudo) y «Crear oferta» (`/ofertas/nueva?producto=<productId>`).
    - Si `simulated > 0`, añade el aviso «N páginas se redactaron con el proveedor simulado: reescríbelas o redáctalas con un proveedor real».
    - Si el job falló, muestra `lastError`.
12. **Reconocer la nota de forma fiable.** En `funnel.copywrite`, cada nota pasa a ser un objeto estructurado `{ pageId, title, reason, code }`, con `code: "missing_approved_offer"` cuando se trata de la página de venta sin oferta. Así se evita interpretar texto libre. La UI admite también el formato antiguo (`string[]`) de los jobs ya guardados.
13. **`/tareas`:** para `funnel.copywrite` y `sales-page.flow`, el resultado se muestra como texto legible (recuentos y notas) en lugar del JSON truncado. Para el resto de tipos se mantiene el formato actual.

## 5. Fuera de alcance

- Publicar, solicitar la publicación o aprobar páginas de forma automática. Los agentes nunca lo hacen.
- Que los agentes propongan precio, garantía, descuentos o bonos (siguen copiándose de lo que registró una persona).
- Que el diseñador elija imágenes, videos, colores fuera del esquema, HTML o CSS libre, o plantillas nuevas.
- Integrar el flujo en embudos (crear captación o gracias) o modificar páginas existentes.
- Cambiar o eliminar el flujo `offer-draft` de `coordinator.ts` (S-8).
- WebSockets o SSE (S-5).
- Notificaciones por email al aprobador.
- Que los avisos del revisor bloqueen la publicación (S-6).

**Siguientes iteraciones:**
- Ejecutar el flujo para las páginas de un embudo completo.
- Volver a revisar una página ya editada a demanda («Revisar afirmaciones»).
- Elegir entre varias ofertas aprobadas al lanzar.
- Notificaciones a OWNER/ADMIN cuando hay aprobaciones pendientes.

## 6. Criterios de aceptación

**Flujo y permisos**
- **CA-1.** En la ficha de un producto no archivado, un usuario con `data:write` y `ai:run` ve el botón «Crear página de venta con IA». Un VIEWER no lo ve, y si invoca la acción recibe un error de permisos.
- **CA-2.** Pulsar el botón crea un `SalesPageFlow` de la organización activa, encola un job `sales-page.flow` (visible en `/tareas`), audita `sales_page_flow.start` y redirige a la pantalla del flujo con los cinco pasos.
- **CA-3.** Pulsar el botón otra vez con un flujo no terminal para ese producto no crea un segundo flujo: lleva al existente.
- **CA-4.** Con un producto sin ofertas y el proveedor simulado, al ejecutar `npm run worker -- --once` se cumple todo lo siguiente:
  - existe una oferta DRAFT o PENDING_APPROVAL con el precio y la moneda del producto;
  - hay una versión del estratega marcada como simulada;
  - hay una `Approval` PENDING `offer.approve`;
  - el flujo está en `WAITING_APPROVAL`, con los pasos 1 = Completado (Simulado) y 2 = Esperando aprobación;
  - no se ha creado ninguna página.
- **CA-5.** Con un producto que ya tiene una oferta no archivada con versión aprobada, los pasos 1 y 2 quedan «Omitido» con el nombre de la oferta y el flujo continúa sin crear oferta ni aprobación.
- **CA-6.** En la espera de aprobación, un OWNER/ADMIN ve «Aprobar oferta y continuar» y un MEMBER no lo ve: ve el texto de espera. Al pulsarlo, la versión queda aprobada (`currentVersionId`), se audita `approval.approve` y se encola un nuevo job del flujo.
- **CA-7.** Aprobar la misma versión desde `/aprobaciones` también reanuda el flujo (se encola su job).
- **CA-8.** Rechazar la versión deja el flujo en `WAITING_APPROVAL` con la nota de rechazo visible. Si se edita la oferta, se solicita de nuevo la aprobación y se aprueba, el flujo se reanuda.
- **CA-9.** Ningún contexto con `actorType` distinto de USER puede aprobar la oferta del flujo (lo comprueba una prueba). El job nunca llama a `decideApproval`.
- **CA-10.** Tras la reanudación y `npm run worker -- --once`, existe una página nueva con estas propiedades:
  - es de tipo SALES y está en estado DRAFT;
  - está vinculada a la oferta aprobada y al producto, sin embudo;
  - su plantilla es una de las de venta de `PAGE_TEMPLATES`;
  - su `design` es válido según `designSchema`;
  - sus secciones activas tienen texto del copywriter con `simulated: true`.

  El flujo queda en `SUCCEEDED`, con el enlace «Abrir la página en el editor».
- **CA-11.** La página resultante nunca está en PUBLISHED ni en PENDING_APPROVAL, y el flujo no crea ninguna `Approval` de `content.publish`.
- **CA-12.** Si se ejecuta dos veces el job de un flujo ya completado, o de uno cuyo paso 3 ya creó la página, no se crea una segunda página ni una segunda oferta.

**Agentes nuevos**
- **CA-13.** `page-designer` y `claims-reviewer` aparecen en `/agentes` con nombre, propósito, versión de instrucciones y límites, y sus ejecuciones quedan en `AgentRun` con `simulated` correcto.
- **CA-14.** El mock de `page-designer` elige `producto-fisico` para PHYSICAL, `venta-completa` para DIGITAL y `venta-corta` para SERVICE, y activa TERMS si `sourcing` es DROPSHIPPING o MADE_TO_ORDER. `check` rechaza los casos siguientes, cada uno con una prueba:
  - una plantilla de captación o de gracias;
  - una sección ajena a la plantilla;
  - GUARANTEE activa sin garantía en la oferta;
  - BONUSES activa sin complementos;
  - IMAGE o VIDEO activas;
  - un tema o fuente fuera de la lista.
- **CA-15.** El revisor, con el mock, genera un aviso en la sección cuyo texto contiene «garantía», «testimonio» o «descuento» no registrados en la oferta, y no genera ninguno si el texto no los contiene. Lo cubre una prueba con texto fijado.
- **CA-16.** Los avisos se guardan en `reviewWarnings` de su sección. En el editor `/paginas/<id>` se ven junto a esa sección. Al guardar la sección una persona, desaparecen.
- **CA-17.** `publishProblems` sigue bloqueando la publicación por texto simulado y por afirmaciones no respaldadas: las pruebas existentes pasan sin modificarse.

**Progreso y errores**
- **CA-18.** La pantalla del flujo se actualiza sola, sin recargar manualmente, mientras hay un paso en cola o en ejecución, y deja de refrescarse en `WAITING_APPROVAL`, `SUCCEEDED`, `FAILED` y `CANCELLED`.
- **CA-19.** Cada paso ejecutado con el proveedor simulado muestra la marca «Simulado».
- **CA-20.** Si un agente termina en `BUDGET_EXCEEDED`, `TIMED_OUT`, `FAILED` o `REJECTED_POLICY` (forzado en una prueba), se cumple todo lo siguiente:
  - el paso queda «Fallido» con un mensaje en español sin trazas internas;
  - el flujo queda en `FAILED`;
  - los pasos posteriores quedan pendientes;
  - con la oferta aprobada, «Reanudar» repite solo desde el paso fallido.
- **CA-21.** El job `sales-page.flow` está en `JOB_TYPES`, valida su payload con Zod (un `flowId` vacío se rechaza al encolar) y tiene al menos una prueba en `tests/jobs.test.ts` que recorre CA-4 → CA-6 → CA-10 con el proveedor simulado.
- **CA-22.** Un flujo de otra organización devuelve «no encontrado» en la consulta, la aprobación, la reanudación y la cancelación (prueba de aislamiento).

**Diagnóstico de embudos**
- **CA-23.** En la ficha de un embudo cuyo último `funnel.copywrite` omitió la página de venta por falta de oferta, se ve el bloque «Redacción con IA» con:
  - los recuentos;
  - la nota legible de esa página («Venta: falta una oferta con una versión aprobada» o equivalente);
  - los enlaces «Crear página de venta con IA» y «Crear oferta» (`/ofertas/nueva?producto=<productId>`), que llevan al producto correcto.
- **CA-24.** Si el job redactó páginas con el proveedor simulado, el bloque indica cuántas.
- **CA-25.** Las notas antiguas (`string[]`) de jobs ya guardados se muestran sin errores.
- **CA-26.** En `/tareas`, los resultados de `funnel.copywrite` y `sales-page.flow` se ven como texto legible y no como JSON truncado.

**Calidad**
- **CA-27.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` terminan sin errores. No se desactiva ninguna regla ni se elimina ninguna prueba.
- **CA-28.** Todos los textos nuevos de la interfaz están en español, y la pantalla del flujo es usable a 390 px de ancho.
- **CA-29.** La migración solo añade la tabla y el enum nuevos, y su reversión (borrar la tabla y el enum) no afecta a ningún dato existente.

## 7. Riesgos y restricciones

- **Aprobación humana (riesgo 3).** `offer.approve` es de riesgo 3. La aprobación con un clic reutiliza `decideApproval` sin atajos: OWNER/ADMIN y `actorType === "USER"`. El job se ejecuta como SYSTEM y no puede aprobar. Hay que revisar que `resumeFlowsForOffer` se llame después de confirmar la transacción, para no encolar trabajo si la decisión se revierte.
- **Veracidad (RF-3, RF-4).**
  - El estratega no fija precio ni garantía: se copian del producto o de la versión anterior.
  - Al crear la oferta automáticamente, la garantía siempre es `null` (además, `assertGuaranteeByHuman` lo impide).
  - El diseñador no puede activar GUARANTEE o BONUSES sin datos que las respalden.
  - Todo lo simulado se marca así en la base de datos y en la interfaz.
- **Seguridad de contenido.** El diseñador solo devuelve claves de listas cerradas. Su salida se valida con Zod y con `designInputSchema` antes de guardarla. No hay HTML, CSS ni URLs. El texto sigue renderizándose como texto plano.
- **Inyección de instrucciones.** Los datos del producto y de la oferta van en `dataBlock` y se aplican las `SAFETY_RULES`. Los avisos del revisor son texto plano acotado.
- **Coste.** Cada paso pasa por `runAgent` (presupuesto por ejecución y mensual, tokens, tiempo). En las pruebas solo se usa el proveedor simulado y no se gasta dinero. Un flujo completo con proveedor real son cuatro ejecuciones de agente: estratega, diseñador, copywriter y revisor. El coste real es desconocido hasta medirlo, y no se debe estimar sin datos.
- **Datos REAL/TEST/DEMO.** Productos, ofertas y páginas no tienen `dataOrigin`. Los scripts manuales de `.local/` solo deben usar una organización y unos productos de prueba. Las pruebas automáticas usan `DATABASE_URL_TEST`.
- **Migración.** Es aditiva y reversible (tabla y enum nuevos), pero el coordinador debe pedir autorización al usuario antes de crearla. Solo debe afectar al clúster del proyecto (puerto 5433), nunca al 5432. Si no se autoriza, la alternativa es guardar el estado del flujo en un `AgentRun` padre (`task-coordinator`), con el estado en `output` y la espera expresada en ese JSON. Es menos legible y complica las consultas.
- **Concurrencia.**
  - Un solo flujo no terminal por producto.
  - Al reanudar, el job comprueba el estado del flujo antes de actuar, para que dos reanudaciones simultáneas no dupliquen pasos (actualización condicional del estado, como en `decideApproval`).
  - Cancelar un flujo en espera no retira la aprobación pendiente de la oferta: la oferta es un objeto independiente. Esto se indica en la interfaz.
- **Rendimiento.** El refresco periódico consulta un solo flujo por id (índice por clave primaria) y se detiene en los estados terminales y en la espera. La búsqueda del último `funnel.copywrite` por `payload.funnelId` se acota con `organizationId`, `type` y una ventana temporal o un `take`, para no recorrer toda la tabla `Job`.
- **Next 16.** `params` y `searchParams` son Promises. No se usa `Date.now()` en el render: los tiempos relativos se calculan en el servicio. `cacheComponents: false`.
- **Worker.** Sin `npm run worker` en marcha el flujo se queda en cola. La interfaz lo indica igual que hoy en el embudo.
