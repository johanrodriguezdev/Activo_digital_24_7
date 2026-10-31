# Especificación: eliminar, archivar y restaurar campañas

Fecha: 2026-10-25 · Carpeta: `docs/specs/2026-10-25-eliminar-campanas/`

## Requerimiento original

> «Las campañas no se pueden eliminar quiero que revises pasa a los agentes para que sigan mejorando en el desarrollo de la app, porque la verdad aun no esta totalmente terminada».

Detalle añadido por el coordinador:

1. Eliminar una campaña desde su ficha, con confirmación. Solo se permite si no se pierden datos reales, por ejemplo en borradores o archivadas sin gasto, pedidos ni visitas o eventos REAL atribuidos. Si no se puede, se explica el motivo y se ofrece archivar.
2. Archivar y restaurar campañas, si todavía no existe.
3. Acciones por fila y en bloque en la lista: Archivar, Restaurar y Eliminar, con casillas y «marcar todas». Mismo patrón que las páginas de venta y los embudos: `ActionForm` con `data-confirm`, como máximo 100 a la vez, aplicadas una a una con sus reglas y con un mensaje que explique las omitidas.
4. Solo pueden hacerlo personas con permiso de escritura, nunca agentes. La auditoría va en la misma transacción, con riesgo 2.
5. Revisar el módulo de campañas en busca de otros problemas evidentes. Solo entran en alcance los pequeños y seguros.

## Interpretación

Hoy, quien planifica campañas (propietario, administrador o miembro) acumula borradores de prueba y campañas viejas que no puede quitar de la vista ni borrar. Archivar una campaña es posible en algunos estados, pero es irreversible. Hay que darle:

- un borrado definitivo y seguro, que nunca destruya historial real;
- un archivado reversible;
- gestión en bloque desde la lista, igual que en Páginas y Embudos.

**Supuestos:**

- **S-1. Estados que se pueden eliminar:** solo DRAFT y ARCHIVED, igual que en las páginas. Una campaña ACTIVE, PAUSED o COMPLETED se archiva primero.
- **S-2. Datos que impiden el borrado:**
  - pedidos REAL;
  - gastos REAL;
  - eventos de analítica REAL (visitas, clics…);
  - variantes con resultados registrados a mano (impresiones, clics o conversiones distintos de `null`). Esos números se copian de la plataforma de anuncios real y `ContentVariant` no tiene `dataOrigin`, así que se tratan como datos reales.
- **S-3. Qué pasa con los datos TEST/DEMO al borrar:**
  - Los eventos de analítica TEST/DEMO de la campaña se borran con ella, como en `deleteFunnel`.
  - Los pedidos y gastos TEST/DEMO no se borran. Pierden el vínculo (`onDelete: SetNull` en el esquema) y el número de afectados queda en la auditoría.
  - Las variantes se borran en cascada (`onDelete: Cascade`).
- **S-4. Destino al restaurar:** una campaña archivada vuelve a **Borrador** (DRAFT). No se guarda su estado anterior, y hacerlo exigiría una migración. Mismo criterio que «Restaurar como borrador» en las páginas.
- **S-5. Archivar una campaña en marcha:** desde ACTIVE o PAUSED sigue sin poder archivarse directamente; antes hay que marcarla como terminada. Se mantiene la máquina de estados actual, pero el mensaje explica el motivo en lugar del genérico «Ese cambio de estado no está permitido.».
- **S-6. Nivel de riesgo de la auditoría:** archivar, restaurar y eliminar auditan con riesgo 2, como pide el coordinador. El cambio de estado ya audita `campaign.status` con riesgo 2.

## Estado actual

**Servicio** `src/server/modules/campaigns/service.ts`:

- Las transiciones están en `TRANSITIONS`:
  - DRAFT → ACTIVE o ARCHIVED;
  - ACTIVE → PAUSED o COMPLETED;
  - PAUSED → ACTIVE o COMPLETED;
  - COMPLETED → ARCHIVED;
  - **ARCHIVED → ninguno: no se puede restaurar.**
- `changeCampaignStatus` comprueba `assertCan(ctx, "data:write")` y `assertHuman`. Usa `updateMany` con el estado actual (control de concurrencia) y audita `campaign.status` con riesgo 2.
- No existe ninguna función de borrado ni de acción en bloque.
- `listCampaigns` oculta las archivadas salvo que se filtre `status=ARCHIVED`. Devuelve `_count` de variantes y pedidos, con un máximo de 200.
- Los agentes tienen `data:write` (`src/server/permissions.ts:29`), así que la comprobación `ctx.actorType === "USER"` es imprescindible.

**Esquema** `prisma/schema.prisma`, modelo `Campaign`:

- Enum `CampaignStatus`: DRAFT, ACTIVE, PAUSED, COMPLETED, ARCHIVED.
- Relaciones:
  - `ContentVariant.campaign`: `onDelete: Cascade`.
  - `Order.campaign`, `Expense.campaign` y `AnalyticsEvent.campaign`: `onDelete: SetNull`.
- `Order`, `Expense` y `AnalyticsEvent` tienen `dataOrigin`; `ContentVariant` no.
- **No hace falta ninguna migración.**

**Acciones** `src/app/(app)/campanas/actions.ts`: crear, editar, cambiar estado y gestionar variantes. No hay borrado ni acción en bloque.

**Lista** `src/app/(app)/campanas/page.tsx`:

- Tabla de 7 columnas, sin casillas ni acciones por fila, y sin `hideBelow`.
- El filtro de estado muestra «Todas (sin archivadas)».
- El título del segundo `EmptyState` contiene un ternario muerto (`filters.q || filters.status ? …`), porque ese caso ya se trató antes.

**Ficha** `src/app/(app)/campanas/[id]/page.tsx`:

- La tarjeta «Estado» se dibuja con `transitions.map` usando `STATUS_ACTION[s]!`. `STATUS_ACTION` no tiene entrada para `DRAFT`: si se añade ARCHIVED → DRAFT a `TRANSITIONS` sin añadirla aquí, la ficha falla.
- En una campaña archivada `transitions` está vacío, así que la tarjeta no aparece y no hay forma de restaurarla.
- Las variantes de una campaña archivada siguen mostrando «Aprobar», «Archivar» y «Editar». `setVariantStatus` no comprueba si la campaña está archivada, aunque `createVariant` y `updateCampaign` sí lo hacen.

**Patrón que hay que reutilizar:**

- Servicios:
  - `src/server/modules/sales-pages/service.ts`: `pageDeletionBlockers`, `deleteSalesPage`, `bulkSalesPages`;
  - `src/server/modules/funnels/service.ts`: `deleteFunnel`, `bulkFunnels`.
- Utilidades:
  - `idList` (máximo 100) y `BulkResult`, en `src/server/validation.ts`;
  - `parseListInput`, en `src/server/errors.ts`;
  - `bulkInput` y `bulkMessage`, en `src/server/actions.ts`.
- Interfaz:
  - `SelectAllCheckbox` y `SubmitButton`, con `confirm`, `{n}` y `destructive`, en `src/components/form.tsx`;
  - la lista `src/app/(app)/paginas/page.tsx` (casillas `ids`, botones `intent="archive:<id>"`, barra «Con las marcadas:»);
  - la ficha de página, con los botones Archivar, Restaurar y Eliminar.

**Otros usos de campañas:**

- `listCampaignOptions` alimenta los selectores de Pedidos y Gastos (`src/app/(app)/pedidos/nuevo`, `src/app/(app)/gastos`) y excluye las archivadas.
- `src/server/modules/launch/service.ts` crea campañas.
- `src/server/modules/funnels/analytics.ts` atribuye eventos públicos por `utmCampaign`.
- `pageDeletionBlockers` impide borrar una página enlazada a una campaña. Eliminar la campaña desbloquea ese borrado.

**Capturas** (`capturas-antes/`):

- `escritorio_campanas.png`: lista sin casillas ni acciones.
- `escritorio_campanas_status_ARCHIVED.png`: vista de archivadas.
- `movil_campanas.png`: a 390 px la tabla se corta (solo se ven Campaña, Canal y Estado, y el resto exige desplazamiento horizontal). El texto del filtro «Todas (sin archiva…» aparece truncado.

## Alcance

### Servicio (`src/server/modules/campaigns/service.ts`)

1. **Restaurar:** añadir `ARCHIVED: ["DRAFT"]` a `TRANSITIONS`. Restaurar se hace con `changeCampaignStatus(ctx, id, "DRAFT")`, que ya audita `campaign.status` (riesgo 2, `from`/`to`).
2. **Mensaje al archivar una campaña en marcha:** en `changeCampaignStatus`, si el destino es ARCHIVED y el estado actual es ACTIVE o PAUSED, lanzar `PolicyError("Está en marcha: márcala como terminada antes de archivarla.")`. En el resto de casos se mantiene el mensaje genérico.
3. **Motivos que impiden borrar:** nueva función `campaignDeletionBlockers(ctx, campaignIds, client = db)` que devuelve una lista de motivos en español (vacía si se puede borrar). Filtra siempre por `organizationId`. Cubre estos casos:
   - Estado distinto de DRAFT o ARCHIVED: «está activa, pausada o terminada: archívala antes de eliminarla». Si está en marcha, hay que indicar que antes se marque como terminada.
   - Pedidos REAL atribuidos.
   - Gastos REAL atribuidos.
   - Eventos de analítica REAL.
   - Variantes con resultados registrados (S-2).

   Cada motivo empieza por «“Nombre”» y termina recomendando archivar para conservar el historial.
4. **Estado de borrado en la ficha:** nueva función de lectura `campaignDeletionState(ctx, campaignId)`, con `assertCan(ctx, "data:read")`. Devuelve `{ deletable: boolean, reasons: string[] }` para la ficha.
5. **Eliminar:** nueva función `deleteCampaign(ctx, campaignId)`.
   - Comprueba `assertCan(ctx, "data:write")` y `ctx.actorType === "USER"`; si no es una persona, lanza `ForbiddenError("Solo una persona puede eliminar una campaña.")`.
   - Dentro de `db.$transaction`, en este orden:
     1. Carga la campaña filtrando por `organizationId`; si no existe, `NotFoundError`.
     2. Vuelve a calcular los motivos con `tx`; si hay alguno, `PolicyError`.
     3. Cuenta los pedidos y gastos TEST/DEMO que van a quedar sin vínculo.
     4. Borra los eventos de analítica de la campaña con `dataOrigin` distinto de REAL.
     5. Borra la campaña (las variantes caen en cascada).
     6. Audita en la misma transacción `campaign.delete`, `entityType: "Campaign"`, riesgo 2, con estos `metadata`:
        - `name`, `status`, `channel`;
        - `budget` como texto o `null`;
        - `currency`;
        - `variants` (número);
        - `unlinkedTestOrders` y `unlinkedTestExpenses`.
6. **Acciones en bloque:** nuevo `campaignBulkSchema = z.object({ intent: z.enum(["archive", "restore", "delete"]), ids: idList("Marca al menos una campaña.") })`.

   Nueva función `bulkCampaigns(ctx, raw): Promise<BulkResult & { intent }>`, copia del patrón de `bulkFunnels`:
   - comprueba `assertCan`, la condición de persona y `parseListInput`;
   - elimina ids duplicados y carga los nombres filtrando por `organizationId`;
   - si un id no existe, lo omite con «Una campaña ya no existe.»;
   - aplica las acciones una a una:
     - `archive`: `changeCampaignStatus(…, "ARCHIVED")`;
     - `restore`: `changeCampaignStatus(…, "DRAFT")`. Si la campaña no está archivada, lanza `PolicyError("Solo se restauran campañas archivadas.")`;
     - `delete`: `deleteCampaign`;
   - captura solo `PolicyError` y `NotFoundError` como omisiones, con el formato «“Nombre”: motivo». Cualquier otro error se relanza.

### Acciones (`src/app/(app)/campanas/actions.ts`)

7. **Eliminar desde la ficha:** `deleteCampaignAction(campaignId, _prev, formData)`. Llama a `requireTenant`, `runAction` y `deleteCampaign`, y revalida `/campanas`, `/pedidos`, `/gastos` y `/paginas`. Si todo va bien, redirige a `/campanas`.
8. **Acción en bloque:** `bulkCampaignsAction(_prev, formData)` usa `bulkInput(formData)` y `bulkCampaigns`. Revalida `/campanas` y devuelve `bulkMessage(result, ["campaña", "campañas"], verbo)`, con estos verbos:
   - archive: «archivada» / «archivadas»;
   - restore: «restaurada como borrador» / «restauradas como borrador»;
   - delete: «eliminada» / «eliminadas».
9. Mensaje de `changeCampaignStatusAction` cuando el destino es DRAFT: «Campaña restaurada como borrador.».

### Lista (`src/app/(app)/campanas/page.tsx`)

10. **Casillas y botones** (solo si `can(tenant, "data:write")`), siguiendo `paginas/page.tsx`:
    - una columna de casillas `ids` con `aria-label` «Marcar “Nombre”»;
    - `SelectAllCheckbox` con la etiqueta «Marcar todas las campañas»;
    - toda la tabla envuelta en `ActionForm action={bulkCampaignsAction}`;
    - una barra «Con las marcadas:» con estos botones:
      - «Restaurar», si el filtro es ARCHIVED; si no, «Archivar»;
      - «Eliminar», con `variant="danger"`.

      Sus textos de confirmación usan `{n}`. El de eliminar avisa de que no se puede deshacer y de qué campañas se omiten (activas, pausadas o terminadas, y las que tienen pedidos, gastos, visitas reales o resultados registrados).
11. **Acciones por fila**, con `SubmitButton name="intent" value="archive:<id>" | "restore:<id>" | "delete:<id>"` y su `confirm`:
    - «Restaurar» si está ARCHIVED;
    - «Archivar» si está DRAFT o COMPLETED;
    - «Eliminar» (`destructive`) si está DRAFT o ARCHIVED;
    - ninguna acción de archivado si está ACTIVE o PAUSED.

    La confirmación de eliminar sigue este modelo: «¿Eliminar “Nombre” para siempre? Se borran sus variantes y sus datos de prueba. No se puede deshacer.».
12. **Problemas pequeños de la lista:**
    - poner `hideBelow` en las columnas secundarias para que a 390 px no haga falta desplazamiento horizontal:
      - Canal: `sm`;
      - Presupuesto previsto: `md`;
      - Variantes y Pedidos: `lg`;
      - Fechas: `md`;
    - cambiar la opción del filtro «Todas (sin archivadas)» por «Sin archivar», como en Páginas;
    - quitar el ternario muerto del título del `EmptyState` y dejar «Aún no hay campañas».

### Ficha (`src/app/(app)/campanas/[id]/page.tsx`)

13. Añadir `DRAFT: { label: "Restaurar como borrador" }` a `STATUS_ACTION`, para que la tarjeta «Estado» muestre el botón en las campañas archivadas.
14. **Zona de eliminación**, solo con `canWrite`:
    - Si la campaña se puede borrar (`campaignDeletionState`), un `ActionForm action={deleteCampaignAction.bind(null, campaign.id)}` con `confirmMessage`, que avisa de que es para siempre, que se borran variantes y eventos de prueba, y que los pedidos y gastos de prueba quedan sin campaña. El botón es `SubmitButton variant="danger" pendingText="Eliminando…"` con el texto «Eliminar campaña».
    - Si no se puede, el texto «No se puede eliminar:» seguido de la lista de motivos y la recomendación de archivarla. El botón Archivar ya está en la tarjeta «Estado» cuando la transición lo permite.
15. **Variantes de una campaña archivada:**
    - se ocultan «Aprobar», «Archivar» y «Editar»; «Registrar resultados» se mantiene, porque los datos pueden llegar después;
    - en el servicio, `setVariantStatus` lanza `PolicyError("La campaña está archivada.")` si la campaña está ARCHIVED.

### Pruebas (`tests/campaigns.test.ts`)

16. Casos nuevos:
    - restaurar ARCHIVED → DRAFT;
    - archivar desde ACTIVE da el mensaje específico;
    - borrar un borrador sin datos, comprobando que se borran sus variantes y sus eventos TEST, que los pedidos TEST quedan con `campaignId = null` y que se audita `campaign.delete` con riesgo 2;
    - el borrado se bloquea por:
      - un pedido REAL;
      - un gasto REAL;
      - un evento REAL;
      - resultados registrados;
      - el estado ACTIVE;
    - un agente (`actorType` distinto de USER) no puede borrar ni usar el bloque;
    - un usuario VIEWER no puede borrar ni usar el bloque;
    - otra organización no puede borrar la campaña (NotFound);
    - el bloque mixto aplica unas y omite otras con su motivo;
    - más de 100 ids dan error de validación;
    - `setVariantStatus` se rechaza en una campaña archivada.

## Fuera de alcance

- Cualquier migración. No hace falta ninguna: no se guarda el estado anterior al archivar (ver S-4).
- Cambiar la atribución de `funnels/analytics.ts`. Hoy asigna eventos también a campañas **archivadas**, y la elegida es la más reciente con el mismo `utmCampaign`, que no es único. Queda anotado como problema para otra iteración.
- Avisar de `utmCampaign` duplicados entre campañas.
- Restaurar variantes archivadas.
- Borrar en cascada pedidos o gastos TEST/DEMO.
- Duplicar campañas.
- Paginar más allá de 200 resultados.
- Mostrar en la ficha los resultados TEST/DEMO por separado.
- Publicar anuncios, conectar con plataformas o gastar presupuesto (prohibido).

**Siguientes iteraciones:**

- excluir las campañas archivadas de la atribución y avisar de UTM duplicadas;
- duplicar una campaña;
- restaurar variantes.

## Criterios de aceptación

- **CA-1.** En la ficha de una campaña ARCHIVED, una persona con `data:write` ve «Restaurar como borrador». Al pulsarlo, la campaña queda en DRAFT y se registra en auditoría `campaign.status` con riesgo 2 y `from: ARCHIVED, to: DRAFT`.
- **CA-2.** Archivar una campaña ACTIVE o PAUSED (desde el servicio o desde el bloque) falla con «Está en marcha: márcala como terminada antes de archivarla.». DRAFT y COMPLETED se archivan correctamente.
- **CA-3.** Una campaña DRAFT o ARCHIVED sin pedidos, gastos ni eventos REAL, y sin resultados registrados en variantes, muestra en su ficha «Eliminar campaña». Tras confirmar en el diálogo, la campaña desaparece, se redirige a `/campanas` y existe un registro de auditoría `campaign.delete` con riesgo 2 y metadatos `name`, `status`, `variants`, `unlinkedTestOrders` y `unlinkedTestExpenses`, escrito en la misma transacción.
- **CA-4.** Tras eliminar:
  - las variantes de la campaña ya no existen;
  - sus eventos de analítica TEST o DEMO ya no existen;
  - sus pedidos y gastos TEST o DEMO siguen existiendo, con `campaignId = null`.
- **CA-5.** El borrado no se permite si la campaña tiene alguno de estos datos: un pedido REAL, un gasto REAL, un evento REAL o una variante con impresiones, clics o conversiones registrados. En ese caso:
  - la ficha no muestra el botón «Eliminar campaña»;
  - la ficha lista el motivo y recomienda archivar;
  - el servicio lanza `PolicyError`;
  - no se borra nada.
- **CA-6.** Una campaña ACTIVE, PAUSED o COMPLETED no se puede eliminar, ni desde la ficha ni desde el servicio ni desde el bloque. El motivo indica que antes hay que archivarla y, si está en marcha, terminarla.
- **CA-7.** Con `actorType` distinto de USER (agente), `deleteCampaign`, `bulkCampaigns` y `changeCampaignStatus` lanzan `ForbiddenError`. Con un rol sin `data:write` (VIEWER) también fallan, y la lista y la ficha no muestran casillas ni botones de archivar, restaurar o eliminar.
- **CA-8.** Desde otra organización, `deleteCampaign` y `bulkCampaigns` no afectan a la campaña: dan `NotFoundError` o la omiten con «Una campaña ya no existe.».
- **CA-9.** La lista de campañas, para quien tiene `data:write`, muestra:
  - una casilla por fila y una casilla «marcar todas»;
  - una barra «Con las marcadas:» con Archivar (o Restaurar en el filtro Archivadas) y Eliminar;
  - acciones por fila según el estado, como se describe en el punto 11 del alcance.

  Todos los botones piden confirmación (`data-confirm`), y el texto del bloque incluye el número de campañas marcadas.
- **CA-10.** Una acción en bloque con campañas mixtas aplica las que cumplen las reglas. El mensaje dice «N campañas archivadas/eliminadas/restauradas como borrador.» y, si hay omitidas, «No se aplicó a M: “Nombre”: motivo…». Si no se aplicó a ninguna, se muestra como error con los motivos.
- **CA-11.** Enviar más de 100 ids a `bulkCampaigns` falla con «Como máximo 100 a la vez.». Enviar cero falla con «Marca al menos una campaña.».
- **CA-12.** A 390 px de ancho, la tabla de `/campanas` no necesita desplazamiento horizontal para ver las columnas visibles. El filtro muestra «Sin archivar» sin truncarse.
- **CA-13.** En una campaña ARCHIVED, la ficha no muestra «Aprobar», «Archivar» ni «Editar» en las variantes, y `setVariantStatus` lanza `PolicyError("La campaña está archivada.")`.
- **CA-14.** El código cumple estas condiciones:
  - todos los textos nuevos están en español;
  - no hay `Date.now()` en el render;
  - no hay acceso a Prisma desde `src/app`;
  - las consultas nuevas filtran por `organizationId`;
  - las entradas se validan con Zod (`parseInput` o `parseListInput`).
- **CA-15.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` pasa sin errores, con las pruebas nuevas del punto 16 del alcance incluidas.

## Riesgos y restricciones

- **Pérdida de datos:** el borrado es irreversible. Por eso los motivos se recalculan dentro de la transacción del borrado, para evitar que entre la comprobación y el borrado llegue un pedido o un evento REAL. Nunca se borran pedidos, gastos ni eventos REAL. Los pedidos y gastos TEST/DEMO quedan sin campaña (el número va en la auditoría) y sus totales dejan de aparecer atribuidos a esa campaña.
- **Separación REAL/TEST/DEMO:** las consultas de motivos filtran `dataOrigin: "REAL"`. El borrado de eventos usa `dataOrigin: { not: "REAL" }`, igual que en `deleteFunnel` y `deletePagesTx`.
- **Permisos:** los agentes tienen `data:write`, así que la comprobación `actorType === "USER"` es obligatoria en borrar, en el bloque y en los cambios de estado (estos ya la tienen). Ningún agente ni tarea en segundo plano debe poder invocar estas funciones: no se registran en `agents/registry.ts` ni en `jobs/registry.ts`.
- **Multiorganización:** todas las lecturas y escrituras filtran por `ctx.organizationId`. El bloque solo carga los nombres de la organización actual.
- **Concurrencia:** `changeCampaignStatus` ya usa `updateMany` con el estado previo. `deleteCampaign` debe hacer la comprobación y el borrado en una sola transacción.
- **Rendimiento:** el bloque está limitado a 100 campañas, cada una con su propia transacción (como en `bulkFunnels`), lo que es aceptable. `campaignDeletionBlockers` usa conteos (`_count` con `where`) y no carga filas.
- **Dinero:** el `budget` se guarda en la auditoría como texto (`toFixed(2)`) a partir de `Decimal`, nunca como flotante.
- **Efectos colaterales:**
  - al borrar una campaña puede quedar desbloqueado el borrado de una página enlazada; es el comportamiento esperado;
  - las campañas creadas por `launch/service.ts` siguen las mismas reglas.
- **Sin migración:** no se toca `prisma/schema.prisma`. Si durante la implementación pareciera necesaria una migración (por ejemplo, para guardar el estado previo al archivar), hay que parar y pedir autorización al usuario. Debería ser aditiva y reversible.
- **Sin gasto ni publicación:** ningún cambio conecta con plataformas de anuncios ni activa campañas reales.
