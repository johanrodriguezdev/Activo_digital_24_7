# Especificación: «Lanzar embudo» automático con agentes

Carpeta: `docs/specs/2026-10-25-embudo-automatico/` · Fecha: 2026-10-25

## 1. Requerimiento original

> «Como es posible que al estar en un producto y presionar el botón de lanzar embudo al momento de seleccionar que tipo de embudo no se ejecuten los agentes para crear el embudo, el diseño, la pagina de ventas de acuerdo al tipo seleccionado, el agente del angulo de venta la idea es automatizar todo esto no crear paginas genericas para digitar de forma manual, quiero que lo revises para mejorarlo»

## 2. Interpretación

**Problema.** Un emprendedor (rol OWNER, ADMIN o MEMBER con `data:write` y `ai:run`) abre la ficha de un producto, pulsa «Lanzar embudo» y elige el tipo de embudo (por ejemplo «Captación → Venta → Gracias»). Espera que los agentes hagan el trabajo: el ángulo de venta, la estructura, el diseño y el texto de cada página. Hoy recibe páginas con plantillas genéricas («[Resultado principal que consigue tu cliente]») que tiene que rellenar a mano.

**Qué se busca.** Al elegir el tipo de embudo en «Lanzar embudo», se pone en marcha el flujo de agentes en segundo plano. Es el mismo flujo de `src/server/modules/sales-page-flow`, que ya existe, pero ahora respeta el tipo elegido por la persona:

1. Oferta (ángulo y estrategia): el estratega de ofertas trabaja con los datos reales del producto. Si ya hay una oferta aprobada, se reutiliza.
2. Aprobación humana de la oferta: sin oferta aprobada no se escriben páginas de venta.
3. Planificación: el recomendador de embudo confirma y justifica el tipo elegido.
4. Diseño: el diseñador se ejecuta para cada página según su tipo de paso.
5. Redacción: el copywriter escribe cada página.
6. Revisión: el revisor marca las afirmaciones sin respaldo.

El resultado es un embudo con todas sus páginas en BORRADOR y con texto generado. Se puede editar con el editor actual. Nada se publica, aprueba, envía ni gasta de forma automática.

**Supuestos**
- **S-1. El «ángulo de venta» es el paso «Oferta».** Lo cubre el estratega (`offer-strategist`): titular, promesa, público, objeciones y riesgos. No se crea un agente nuevo.
- **S-2. «Upsell» queda fuera.** El requerimiento lo menciona, pero hoy no existe ese tipo de página ni de embudo: `SalesPageKind` solo tiene SALES, OPTIN y THANK_YOU, y `FUNNEL_TEMPLATES` tiene seis plantillas fijas. Añadirlo exige migrar un enum, así que pasa a «Siguientes iteraciones». Esta iteración cubre los tipos de paso que ya existen: captación, venta y gracias.
- **S-3. El planificador no inventa pasos.** Con un tipo elegido, los pasos los fija la plantilla de embudo (`FUNNEL_TEMPLATES`). El recomendador confirma la elección y explica para qué sirve cada paso, con los datos del producto.
- **S-4. El estilo es común a todo el embudo.** El diseñador se ejecuta para cada página y decide su plantilla de página, sus secciones (orden y activación) y su justificación. El estilo visual (tema, tipografía, ancho y color) es el que propone para la página principal y se aplica a todas, para que el embudo sea coherente. Así funciona hoy `insertFunnelFromTemplate`.
- **S-5. Se conserva la creación manual.** Quien no tiene `ai:run`, o prefiere escribir a mano, puede seguir usando el formulario actual como opción secundaria. El camino principal, y el que aparece marcado por defecto, es el automático.
- **S-6. Sin migración.** El tipo elegido se guarda en el JSON `steps` del flujo, validado con Zod (campo `value` del paso `funnel`, que ya existe). No hacen falta columnas nuevas (ver §7, R-9).
- **S-7. Lo que no está en el flujo se configura después.** El nombre del embudo y las direcciones se generan solos, como en el flujo actual: nombre del producto y `freeSlug`. El enlace de pago y la campaña se configuran desde la ficha del embudo con las herramientas que ya existen (`setFunnelCheckoutUrl`, campañas). En el camino automático, el formulario solo pide el tipo de embudo.

## 3. Estado actual (comprobado en el código)

### 3.1 Por qué hoy se crean páginas genéricas

1. **El botón «Lanzar embudo» no está conectado con los agentes.**
   - En `src/app/(app)/productos/[id]/page.tsx` (línea 75), el botón es un enlace a `/embudos/nuevo?producto=<id>`.
   - Ese formulario (`src/app/(app)/embudos/nuevo/page.tsx`) envía `createFunnelAction` (`src/app/(app)/embudos/actions.ts`).
   - La acción llama a `launchFunnel` (`src/server/modules/launch/service.ts`), y esta a `createFunnel` (`src/server/modules/funnels/service.ts`).
   - `createFunnel` crea cada página con `templateSections(pageTpl, …)` (`src/server/modules/sales-pages/templates.ts`), que copia el texto fijo de la plantilla con huecos entre corchetes («[Beneficio 1]», «[Texto del botón]»).
   - **No se ejecuta ningún agente.**
2. **La única ayuda de IA del formulario es parcial y opcional.**
   - La casilla «Redactar todas las páginas con IA al crearlas» está desmarcada por defecto y solo aparece con `ai:run`.
   - Si se marca, encola el job `funnel.copywrite` (`src/server/modules/jobs/registry.ts`), que solo ejecuta el **copywriter**. No intervienen el estratega (ángulo y oferta), el diseñador ni el revisor de afirmaciones.
   - Las páginas de venta sin oferta aprobada se **omiten** (`salesPageCopyBlocker` → `MISSING_OFFER_REASON`) y conservan los corchetes.
   - El selector «Oferta» viene en «Ninguna por ahora» si el producto no tiene una oferta aprobada.
3. **El flujo automático existe, pero está en otro botón y elige el tipo por su cuenta.**
   - «Crear embudo con IA» (`SalesPageFlowButton`, en `src/app/(app)/productos/[id]/pagina-ia/start-button.tsx`) llama a `startSalesPageFlow`, que encola el job `sales-page.flow`.
   - Ese job recorre seis pasos (`FLOW_STEP_KEYS`: offer, approval, funnel, design, copy, review), con pausa para la aprobación humana y reanudación (`afterApprovalDecision` → `resumeFlowsForOffer`).
   - Pero el tipo de embudo lo decide el agente `funnel-planner` (`runFunnelStep`). Con el proveedor simulado es siempre el predeterminado del tipo de producto (`DEFAULT_FUNNEL_BY_PRODUCT_TYPE`). `startSalesPageFlow` solo acepta `productId`, así que **la persona no puede elegir el tipo**.
   - Los dos botones están desconectados: el formulario de «Lanzar embudo» no conoce el flujo y el flujo no conoce el formulario.
4. **El diseñador solo diseña la página principal.**
   - `runDesignStep` ejecuta `page-designer` **una vez**, con `allowedTemplates: [plantilla de la página principal]`.
   - `insertFunnelFromTemplate` aplica esa disposición solo a la página principal (`index === main ? applyLayout(...) : sections`). Las demás páginas (captación, gracias) reciben las secciones fijas de la plantilla, con el estilo compartido.
   - Además, el esquema de entrada del diseñador (`allowedTemplates: z.enum([...SALES_TEMPLATE_KEYS, ...OPTIN_TEMPLATE_KEYS])`, en `src/server/modules/agents/definitions/page-design.ts`) **no admite `gracias`**. Hoy no podría diseñar una página de agradecimiento.
5. **El recomendador rechaza tipos que el formulario sí ofrece.**
   - `funnel-planner.check` solo acepta plantillas recomendadas para el tipo de producto (`allowedFunnelTemplates`).
   - El formulario muestra todas las plantillas, también las no recomendadas. Si una persona eligiera una de ellas, el agente fallaría.

### 3.2 Lo que ya funciona y se reutiliza

- **Máquina de estados `SalesPageFlow`** (`prisma/schema.prisma`, modelo `SalesPageFlow`):
  - pasos en JSON validados por `flowStepsSchema` (`src/server/modules/sales-page-flow/steps.ts`), con `status`, `simulated`, `agentRunId`, `message`, `error` y `value`;
  - un único flujo activo por producto (`pg_advisory_xact_lock`);
  - escrituras condicionadas a `RUNNING` y cancelación;
  - reanudación tras un fallo, una interrupción o la aprobación;
  - mensajes de error en español (`messages.ts`).
- **Paso «Oferta»** (`runOfferStep`): reutiliza la oferta aprobada (oferta y aprobación quedan como SKIPPED) o una pendiente de aprobación. Si no hay ninguna, crea la oferta y el estratega propone una versión (`draftOfferVersionWithAgent`). Nunca copia garantías hechas por la IA.
- **Paso «Aprobación»**: `submitOfferForApproval` y estado `WAITING_APPROVAL`. Solo una persona aprueba (`approveFlowOffer` → `decideApproval`, con `approvals:decide` y `actorType === "USER"`).
- **Paso «Redacción»** (`runCopyStep`): ya redacta **todas** las páginas en borrador del embudo con `generateWithCopywriter`. El copywriter recibe `pageKind` y el contexto del embudo (paso, total, tipo y título del siguiente). Al reanudar no repite las páginas ya redactadas (`isPageCopywritten`).
- **Paso «Revisión»** (`runReviewStep`): `claims-reviewer` revisa cada página y se suman los avisos deterministas (`deterministicReviewWarnings`), guardados en una sola transacción.
- **Pantalla del flujo**: `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx`. Muestra el progreso por pasos, el distintivo «Simulado» (`SimulatedBadge`), el error de cada paso, el bloque de aprobación, «Reanudar» y «Cancelar», y los enlaces al embudo y a la página principal.
- **Modelos**: `Funnel` y `SalesPage` (con `funnelId`, `funnelStep`, `kind`, `status` = DRAFT por defecto, `simulated` y `design`). **No existe un modelo `FunnelStep`**: cada paso es una `SalesPage` con `funnelStep`.
- **Job** `sales-page.flow`: permiso `ai:run`, `maxAttempts: 1`, `timeoutMs: 900_000`.

### 3.3 Capturas (`capturas-antes/`)

- `escritorio_productos_cmvg3dnuu009jlwhx73z2sgq7.png`: ficha del producto digital «Guía de café de especialidad en casa». En la cabecera aparecen los dos botones separados, «Crear embudo con IA» (secundario) y «Lanzar embudo» (principal).
- `escritorio_embudos_nuevo_producto_cmvg3dnuu009jlwhx73z2sgq7.png`: formulario «Lanzar …». Tiene seis plantillas (cuatro marcadas «Recomendada para digital»), datos del embudo, oferta, enlace de pago, campaña opcional y la casilla «Redactar todas las páginas con IA», desmarcada. El botón final es «Crear embudo».
- `escritorio_embudos.png`: listado de embudos.

## 4. Alcance

### A. Entrada: «Lanzar embudo» con el tipo elegido

1. **Formulario `/embudos/nuevo?producto=<id>`, camino automático.**
   - Se muestra si la persona tiene `data:write` y `ai:run` y el producto no está archivado.
   - Es la opción principal: «Crear con agentes de IA (recomendado)».
   - Solo pide el **tipo de embudo**. Ofrece las mismas tarjetas de plantilla, con la recomendada por tipo de producto primero, más una opción «Que la IA recomiende el tipo».
   - Explica en una línea los pasos: oferta, aprobación de una persona, diseño, redacción y revisión. Avisa de que consume presupuesto de IA y de que todo queda en borrador.
   - El botón de envío dice «Lanzar con IA».
2. **Formulario, camino manual.**
   - Es el formulario actual, sin cambios de comportamiento, con la casilla «Redactar con IA».
   - Pasa a ser una opción secundaria: «Crear páginas para completar a mano».
   - Para quien no tiene `ai:run`, es la única opción, como hoy.
3. **Flujo activo.** Si el producto ya tiene un flujo activo (QUEUED, RUNNING o WAITING_APPROVAL):
   - el camino automático muestra un aviso con el estado y el enlace «Ver el flujo en curso»;
   - no se crea un segundo flujo;
   - el tipo de ese flujo no cambia.
4. **Server Action nueva**, por ejemplo `launchFunnelWithAgentsAction`. Sigue el patrón `requireTenant()` → `runAction` → `formToObject` → `revalidatePath`:
   - llama a `startSalesPageFlow` con `{ productId, funnelTemplate? }`;
   - redirige a `/productos/<id>/pagina-ia/<flowId>`;
   - si ya había un flujo activo, redirige a ese flujo.

### B. Servicio del flujo (`src/server/modules/sales-page-flow`)

5. **`startSalesPageFlow` acepta `funnelTemplate` opcional.**
   - Se valida con Zod contra las claves de `FUNNEL_TEMPLATES`; si no es válida, devuelve un `ValidationError` en español.
   - Si viene, el paso `funnel` se inicia como PENDING, con `value = <clave>` y el mensaje «Tipo elegido por una persona: «<nombre>».».
   - La auditoría `sales_page_flow.start` incluye `metadata.funnelTemplate` y `metadata.requestedBy: "user"` cuando lo eligió la persona.
   - Sin `funnelTemplate`, el comportamiento no cambia (lo elige el recomendador).
   - El tipo elegido sobrevive a «Reanudar» (`requeue` conserva `value`).
6. **Paso `funnel` con tipo elegido.**
   - Ejecuta `funnel-planner` con la nueva entrada `requestedTemplate`.
   - Con `requestedTemplate`, la única plantilla válida es la elegida, aunque no sea la recomendada para el tipo de producto: `normalize` la fuerza y `check` rechaza cualquier otra.
   - El mensaje del paso nombra el embudo y sus pasos («Captación → Venta → Gracias»), incluye la justificación del agente y, si el tipo no es el recomendado, añade «No es el tipo recomendado para un producto <tipo>».
   - El simulado devuelve `requestedTemplate`.
   - Sube `promptVersion` del recomendador a 2.
7. **Paso `design`: el diseñador por cada página.**
   - Para cada paso de la plantilla, en orden, se ejecuta `page-designer` con `allowedTemplates: [plantilla de ese paso]` y un contexto nuevo y opcional `funnelStep: { kind, step, totalSteps, nextKind }`.
   - El esquema de entrada del diseñador admite también `gracias`. Su `systemPrompt` describe las secciones de `gracias` y añade reglas para THANK_YOU: no activa LEAD_FORM ni PRICING, y solo activa el botón final si hay un paso siguiente.
   - `normalize` y `check` aplican esas reglas en código. Sube `promptVersion` a 5.
   - Solo cuando **todas** las ejecuciones terminan bien se crean el embudo y sus páginas, en **una única transacción** condicionada a `RUNNING`, como hoy.
   - Cada página recibe su propia disposición (secciones y orden) y el estilo de la página principal (S-4).
   - Si falla cualquier ejecución, el paso queda FAILED con el nombre de la página («Gracias: <motivo>») y no se crea nada. «Reanudar» repite el paso completo.
   - `insertFunnelFromTemplate` pasa a aceptar una disposición por paso, por ejemplo `layouts: PageLayout[]`. Sigue validando el diseño con `designInputSchema` y buscando direcciones libres con `freeSlug`.
   - El paso guarda el `agentRunId` de la última ejecución y `simulated = true` si alguna fue simulada.
   - El mensaje enumera las páginas creadas con su plantilla, por ejemplo «3 páginas creadas en borrador: Captación («captacion»), Venta («venta-completa»), Gracias («gracias»)», más la nota sobre las imágenes que ya existe.
8. **Progreso dentro del paso.** En `design`, `copy` y `review`, antes de procesar cada página, el `message` del paso en curso se actualiza a «Página N de M: «<título>»…». La escritura está condicionada a `RUNNING`. Al terminar, se sustituye por el resumen final.
9. **Paso `copy`.** Se mantiene: redacta todas las páginas en borrador del embudo, las de captación y gracias incluidas. No cambia enlaces. Cuando el error es de una página concreta, lo indica («<título>: <motivo>»), como ya hace.
10. **Paso `review`.** Se mantiene: revisa todas las páginas en borrador con texto y suma los avisos deterministas.

### C. Pantallas

11. **Pantalla del flujo** (`/productos/[id]/pagina-ia/[flowId]`):
    - Muestra «Tipo de embudo: <nombre> · elegido por ti» o «· recomendado por la IA», según el origen.
    - Al terminar, el aviso de éxito lista **cada página del embudo** con su tipo (Captación, Venta, Gracias) y el enlace «Editar» a `/paginas/<id>`. Si la página se redactó con el proveedor simulado, lleva el distintivo «Simulado».
    - Los errores por paso, «Reanudar», «Cancelar» y la aprobación siguen como hoy.
12. **Ficha del producto.** El botón «Lanzar embudo» sigue llevando al formulario (apartado A).
    - Sin `ai:run`, el formulario solo muestra el camino manual.
    - El botón «Crear embudo con IA» se mantiene sin cambios: equivale a «Que la IA recomiende el tipo».

### D. Pruebas (proveedor simulado)

13. En `tests/sales-page-flow.test.ts`, añadir casos para:
    - el tipo elegido;
    - un tipo no recomendado;
    - el diseño por página;
    - la ausencia de corchetes tras la redacción;
    - el fallo del diseñador en la segunda página, sin nada creado, y la posterior reanudación;
    - la conservación del tipo al reanudar;
    - el flujo activo existente.
14. Ajustar las pruebas del recomendador y del diseñador: `requestedTemplate`, `gracias` y las reglas de THANK_YOU en `normalize` y `check`.

## 5. Fuera de alcance

- Publicar, solicitar la publicación, aprobar ofertas o páginas, activar campañas o gastar presupuesto de forma automática.
- Que los agentes decidan el enlace de pago, imágenes, videos, garantías, descuentos, bonos o testimonios.
- Pedir en el camino automático el nombre, las direcciones, el enlace de pago, la campaña o el tono (S-7). Se configuran después desde la ficha del embudo.
- Cambiar el camino manual ni el job `funnel.copywrite`.
- Unificar o retirar el botón «Crear embudo con IA».
- Plantillas de embudo o de página nuevas.
- Migraciones de base de datos.
- Tiempo real (SSE o WebSockets). La pantalla del flujo sigue refrescándose como hoy.

**Siguientes iteraciones**
- Pasos de upsell, downsell u oferta adicional: valor nuevo de `SalesPageKind`, plantillas y reglas de publicación. **Requiere una migración aditiva del enum**, con autorización.
- Un planificador que proponga el objetivo de cada paso y lo pase al diseñador y al copywriter.
- Tono y enlace de pago en el camino automático (campo `options Json?` en `SalesPageFlow`, con migración aditiva y autorización).
- Reanudar el diseño página a página sin repetir las ya diseñadas.
- Unificar los dos botones de la ficha del producto (decisión de UX).

## 6. Criterios de aceptación

**Entrada y permisos**
- **CA-1.** Con `data:write` y `ai:run`, en `/embudos/nuevo?producto=<id>` de un producto no archivado aparece el camino «Crear con agentes de IA», marcado por defecto, con las tarjetas de tipo de embudo, la opción «Que la IA recomiende el tipo» y el botón «Lanzar con IA». El camino «Crear páginas para completar a mano» sigue disponible.
- **CA-2.** Sin `ai:run` (por ejemplo, un VIEWER o un rol sin ese permiso), el formulario no muestra el camino automático. Si se invoca la acción automática directamente, devuelve un error de permisos y no crea ningún `SalesPageFlow`.
- **CA-3.** Al elegir «Captación → Venta → Gracias» y pulsar «Lanzar con IA»:
  - se crea un `SalesPageFlow` de la organización activa, con el paso `funnel` en PENDING y `value = "captacion-venta-gracias"`;
  - se encola un job `sales-page.flow`, visible en `/tareas`;
  - se audita `sales_page_flow.start` con `metadata.funnelTemplate`;
  - se redirige a la pantalla del flujo.
- **CA-4.** Con un flujo activo en el producto, el camino automático muestra «Ver el flujo en curso». Enviar la acción no crea otro flujo y no cambia el `value` del paso `funnel` del flujo existente.
- **CA-5.** Un valor de `funnelTemplate` que no está en `FUNNEL_TEMPLATES` devuelve un error de validación en español y no crea ningún flujo.

**Ejecución (proveedor simulado, `npm run worker -- --once`)**
- **CA-6.** Con un producto DIGITAL sin ofertas y el tipo «Captación → Venta → Gracias»:
  - la primera pasada deja el paso `offer` en SUCCEEDED (simulado) y el paso `approval` en WAITING;
  - el flujo queda en WAITING_APPROVAL y no se ha creado ningún `Funnel` ni ninguna `SalesPage`.
- **CA-7.** Tras «Aprobar oferta», hecho por una persona OWNER o ADMIN, y otra pasada del worker, el flujo termina en SUCCEEDED, con estos pasos:
  - `funnel`: SUCCEEDED y `value = "captacion-venta-gracias"`, aunque el predeterminado para un producto digital sea el mismo;
  - `design`, `copy` y `review`: SUCCEEDED.
- **CA-8.** El embudo creado tiene exactamente 3 páginas, en orden y todas con `status = DRAFT`:
  - paso 0: `kind` OPTIN;
  - paso 1: `kind` SALES;
  - paso 2: `kind` THANK_YOU.

  Todas tienen `offerId` igual a la oferta aprobada.
- **CA-9.** Hay **3 ejecuciones** de `page-designer` (`AgentRun`) asociadas al flujo, una por página. La de la página de gracias recibió `allowedTemplates: ["gracias"]`. En la página de gracias no están activas ni LEAD_FORM ni PRICING.
- **CA-10.** Después del paso `copy`, ninguna sección activa con texto (`COPY_SECTION_TYPES`) de las tres páginas contiene «[» en el título, el cuerpo, los elementos o el texto del botón. Cada una tiene `content.agentRunId`.
- **CA-11.** Con un producto DIGITAL y un tipo no recomendado (por ejemplo «Producto físico → Gracias»), el flujo termina con ese embudo. El mensaje del paso `funnel` contiene «No es el tipo recomendado».
- **CA-12.** Con una oferta aprobada previa, los pasos `offer` y `approval` quedan en SKIPPED con el mensaje «Se usa la oferta aprobada «<nombre>».». El flujo llega a SUCCEEDED en una sola pasada, sin pedir aprobación.
- **CA-13.** Sin oferta aprobada, nunca se crea ni se redacta una página de venta. Si se fuerza la reanudación antes de aprobar, sale el motivo «La oferta todavía no tiene una versión aprobada…».
- **CA-14.** Si el diseñador falla en la segunda página (prueba con un proveedor forzado):
  - el paso `design` queda FAILED y su `error` contiene el título del paso de esa página;
  - el flujo queda FAILED y no existe ningún `Funnel` ni ninguna `SalesPage` del flujo.
  - Tras «Reanudar» y otra pasada con el proveedor correcto, el flujo termina con las 3 páginas y el paso `funnel` conserva `value`.
- **CA-15.** Mientras el worker procesa los pasos `design`, `copy` o `review`, el `message` del paso en curso tiene el formato «Página N de M: «…»».

**Pantalla y veracidad**
- **CA-16.** La pantalla del flujo muestra «Tipo de embudo: Captación → Venta → Gracias · elegido por ti». Al terminar, lista las 3 páginas con su tipo y el enlace «Editar», que abre `/paginas/<id>` en el editor actual, y se pueden guardar cambios.
- **CA-17.** Con el proveedor simulado, la cabecera del flujo, cada paso ejecutado y cada página listada muestran «Simulado». En la base de datos, `SalesPageFlow.simulated = true` y las páginas tienen `simulated = true`.
- **CA-18.** Ningún paso cambia el `status` de una página a algo distinto de DRAFT, crea solicitudes de publicación, aprueba la oferta, activa campañas ni escribe `ctaUrl` externos (que empiecen por http). Los únicos enlaces son `#siguiente` o están vacíos.
- **CA-19.** Todas las consultas y escrituras nuevas filtran por `organizationId`. Si una persona de otra organización intenta lanzar el flujo con un `productId` ajeno, recibe «no encontrado» y no se crea nada.

**Regresión**
- **CA-20.** El camino manual crea exactamente lo mismo que antes. «Crear embudo con IA» de la ficha (sin tipo) sigue eligiendo el tipo con el recomendador. Los flujos antiguos de cinco pasos se siguen leyendo (`readSteps`).
- **CA-21.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` terminan sin errores, sin desactivar reglas ni eliminar pruebas. No hay `Date.now()` en el renderizado.

## 7. Riesgos y restricciones

- **R-1. Control humano (riesgo 3).** La aprobación de la oferta solo la decide una persona mediante `decideApproval`. Los agentes no aprueban, no publican, no envían y no gastan. Las páginas quedan en DRAFT y la publicación sigue con `requestPublish` y sus reglas.
- **R-2. Veracidad.**
  - Las salidas simuladas se marcan como «Simulado» en la interfaz y en la base de datos (RF-3).
  - El texto se basa solo en los datos del producto y de la oferta aprobada.
  - Las garantías, bonos y condiciones salen de lo que registró una persona (RF-4).
  - Los valores estimados siguen marcados para confirmar.
  - No se muestran métricas ni resultados inventados.
- **R-3. Datos REAL/TEST/DEMO.** El flujo no crea entidades comerciales con `dataOrigin` (pedidos, prospectos, eventos). Las pruebas y los scripts manuales usan la base de datos de pruebas o datos TEST.
- **R-4. Permisos.** Iniciar el flujo exige `data:write` y `ai:run`, y aprobar exige `approvals:decide` y `actorType === "USER"`. El job comprueba `ai:run` al ejecutarse. Los servicios usan `TenantContext`, `parseInput`, `assertCan` y `audit(ctx, …, tx)`.
- **R-5. Coste de IA.** El diseño pasa de 1 a N ejecuciones, con N ≤ 3 en las plantillas actuales. Si falla una página, «Reanudar» repite todo el diseño. Cada ejecución sigue pasando por los límites de `runAgent` (presupuesto por ejecución y mensual, tokens, tiempo). El formulario avisa del consumo.
- **R-6. Tiempo del job.**
  - `timeoutMs: 900_000`. En el peor caso, con reintentos, la suma de 3 diseños, 3 redacciones y 3 revisiones podría acercarse a ese límite.
  - Si se agota, el paso queda FAILED con `TIMEOUT_MESSAGE` y «Reanudar» continúa: la redacción no repite páginas ya redactadas.
  - El arquitecto debe revisar el valor y documentarlo.
- **R-7. Versiones de instrucciones.** `ensurePromptVersion` conserva la versión activa de cada organización. Subir `promptVersion` no cambia las instrucciones de las organizaciones que ya tienen una versión activa. Por eso las reglas nuevas (tipo forzado, reglas de THANK_YOU) deben estar en `normalize` y `check`, que son código, y no solo en el texto de las instrucciones.
- **R-8. Concurrencia.**
  - Se mantiene un solo flujo activo por producto (bloqueo consultivo).
  - Las escrituras del job están condicionadas a `RUNNING`, y la creación del embudo se hace en una sola transacción que se revierte si el flujo se canceló.
  - Las actualizaciones de progreso (punto 8) también se condicionan y no deben pisar una cancelación.
- **R-9. Migración.**
  - **No se necesita.** El tipo elegido se guarda en `SalesPageFlow.steps` (JSON validado por `flowStepSchema`).
  - Si el arquitecto prefiere una columna (por ejemplo `SalesPageFlow.funnelTemplate String?` u `options Json?`), sería **aditiva y reversible** (nullable, sin datos que transformar, se deshace con `DROP COLUMN`). Aun así, **requiere la autorización expresa del usuario** antes de crearla o aplicarla.
  - No se toca el PostgreSQL del sistema (puerto 5432).
- **R-10. Compatibilidad.** `readSteps` sigue leyendo los flujos antiguos. El campo `value` del paso `funnel` ya existe en el esquema, así que los flujos guardados siguen siendo válidos.
- **R-11. Accesibilidad y textos.** Todos los textos nuevos van en español. Los dos caminos del formulario deben poder elegirse con el teclado y tener etiquetas. En móvil (390 px), las tarjetas y el aviso del flujo activo no deben desbordarse.
