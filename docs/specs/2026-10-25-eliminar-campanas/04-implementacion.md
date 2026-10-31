# Implementación: eliminar, archivar y restaurar campañas

Fecha: 2026-10-25 · Entrada: `01-especificacion.md`, `02-arquitectura.md` y `03-diseno-ux.md` · No había `05-qa.md`.

Sin migraciones y sin cambios en `prisma/schema.prisma`. Sin commits. No se ha ejecutado `npm run build` (bloquearía el servidor de desarrollo) y no se ha tocado ningún dato de la demo.

## Archivos cambiados

| Archivo | Qué y por qué |
|---|---|
| `src/server/modules/campaigns/service.ts` | `ARCHIVED: ["DRAFT"]` en `TRANSITIONS` (restaurar). `changeCampaignStatus` lanza «Está en marcha: márcala como terminada antes de archivarla.» si se archiva desde ACTIVE o PAUSED. Nuevas `campaignDeletionBlockers` (un solo `findMany` con `_count` filtrados: pedidos, gastos y eventos REAL, y variantes con impresiones, clics o conversiones), `campaignDeletionState` (`data:read`), `deleteCampaign` (`data:write` + persona, todo en una transacción, motivos recalculados con `tx`, borra eventos no REAL, `deleteMany` con `organizationId`, auditoría `campaign.delete` con riesgo 2), `campaignBulkSchema` y `bulkCampaigns` (copia de `bulkSalesPages`, con el prefijo condicional `startsWith("«")`). `setVariantStatus` rechaza las campañas archivadas. |
| `src/app/(app)/campanas/actions.ts` | `deleteCampaignAction` (revalida `/campanas`, `/pedidos`, `/gastos` y `/paginas`; `redirect("/campanas")` fuera de `runAction`, como pide `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md`). `bulkCampaignsAction` con `bulkInput` y `bulkMessage`; revalida `/pedidos`, `/gastos` y `/paginas` solo si se elimina. `changeCampaignStatusAction` responde «Campaña restaurada como borrador.», «Campaña archivada.» o «Estado actualizado.». |
| `src/app/(app)/campanas/page.tsx` | Casillas `RowCheckbox`, `SelectAllCheckbox`, `ActionForm` con la barra «Con las marcadas:» (Archivar, o Restaurar con el filtro Archivadas, y Eliminar en rojo) y acciones por fila según el estado, con `title` por fila para lectores de pantalla. `hideBelow` en Canal (`sm`), Presupuesto y Fechas (`md`) y Variantes y Pedidos (`lg`); `tabular-nums` en las cifras. Filtro «Sin archivar». Fuera el ternario muerto del `EmptyState`. |
| `src/app/(app)/campanas/[id]/page.tsx` | `STATUS_ACTION` pasa a `Record<CampaignStatus, …>` con `DRAFT: «Restaurar como borrador»` y sin `!`. La tarjeta «Estado» se dibuja siempre con `canWrite`, con ayudas para ACTIVE/PAUSED y ARCHIVED, y la zona de eliminación (botón «Eliminar campaña» o «No se puede eliminar:» con los motivos). `Notice` amarillo «Campaña archivada». En una campaña archivada se ocultan Aprobar, Archivar y Editar en las variantes (se mantiene «Registrar resultados»). `campaignDeletionState` se pide dentro del `Promise.all` existente, solo con `canWrite`. |
| `src/components/form.tsx` | Nuevo `RowCheckbox({ value, label })`. `RowCheckbox` y `SelectAllCheckbox` van dentro de una etiqueta `-m-3 inline-flex p-3 sm:m-0 sm:p-0` (zona táctil ampliada en móvil). `SubmitButton` acepta `confirmOne` (atributo `data-confirm-one`) y `ActionForm` lo usa cuando hay exactamente una casilla marcada. Ambos cambios son aditivos. |
| `src/app/(app)/paginas/page.tsx` | Usa `RowCheckbox` (desaparece la constante `CHECKBOX`) y `confirmOne` en la barra en bloque. |
| `src/app/(app)/embudos/page.tsx` | Usa `RowCheckbox` y `confirmOne` en la barra en bloque. |
| `tests/campaigns.test.ts` | 7 pruebas nuevas en «archivar, restaurar y eliminar campañas» (ver abajo). Las 7 anteriores no se han tocado. |
| `docs/CHANGELOG.md` | Entrada bajo «[Sin publicar]». |

## Pruebas nuevas (`tests/campaigns.test.ts`)

1. Restaurar ARCHIVED → DRAFT con auditoría `campaign.status` (riesgo 2, `from: ARCHIVED`, `to: DRAFT`). Archivar desde ACTIVE y desde PAUSED da el mensaje específico, y DRAFT → DRAFT mantiene el genérico.
2. `setVariantStatus` rechaza las campañas archivadas («La campaña está archivada.»), y `recordVariantResults` sigue funcionando.
3. Borrado auditado de un borrador: desaparecen la campaña, su variante y sus eventos TEST y DEMO; el pedido y el gasto TEST siguen existiendo con `campaignId = null`; `campaign.delete` tiene riesgo 2 y metadatos `name`, `status`, `channel`, `budget: "500000.00"`, `currency`, `variants: 1`, `unlinkedTestOrders: 1` y `unlinkedTestExpenses: 1`.
4. Motivos que bloquean: pedido REAL, gasto REAL, evento REAL, resultados registrados y estado ACTIVE, cada uno con su texto exacto en `campaignDeletionState` y en el `PolicyError`. Se comprueba que no se borra nada (ni los eventos TEST de la campaña con evento REAL ni las variantes). También COMPLETED («está terminada: archívala…») y una archivada con pedido real.
5. Permisos y aislamiento: un agente (`actorType: "AGENT"`) y un VIEWER reciben `ForbiddenError` en `deleteCampaign`, `bulkCampaigns` y `changeCampaignStatus`. Otra organización recibe `NotFoundError` en `deleteCampaign` y `campaignDeletionState`, y en el bloque la campaña se omite con «Una campaña ya no existe.». La campaña sigue intacta y sin auditoría.
6. Bloque mixto: archivar (la activa se omite con ««Activa»: Está en marcha…» y un id repetido cuenta una vez), restaurar (solo archivadas) y eliminar (la activa y la que tiene un pedido real se omiten sin repetir el nombre, y un id inexistente da «Una campaña ya no existe.»). También se comprueba el texto de `bulkMessage` y que sin ninguna aplicada sea un error.
7. Validación: 0 ids («Marca al menos una campaña.»), 101 ids («Como máximo 100 a la vez.»), acción desconocida («Acción no válida.») y una fila enviada como `intent=delete:<id>` a través de `bulkInput`.

## Desviaciones del diseño y decisiones

- **Plural «¿Archivar 1 campañas?»** El diseño lo dejaba fuera porque «exigiría cambiar `ActionForm`». Se ha hecho con un cambio mínimo y aditivo: la prop opcional `confirmOne` de `SubmitButton` (`data-confirm-one`). Sin ella, todo funciona como antes. Se ha aplicado a las tres barras en bloque (Campañas, Páginas y Embudos) para mantener la coherencia entre ellas. Comprobado en el navegador: con una sola marcada, el diálogo dice «¿Archivar 1 campaña? Si está activa o pausada se omite: márcala como terminada antes de archivarla.» (el diálogo se canceló sin enviar).
- **Zona táctil de las casillas (D-8).** Se ha aplicado dentro de `RowCheckbox` y de `SelectAllCheckbox`, y por tanto en las tres listas, como pedía el diseño («nunca solo en Campañas»). Medido a 390 px: casilla de 16 × 16 px, zona pulsable de 40 × 42 px. Pulsar en una esquina de la zona, fuera del cuadro, marca la casilla. La fila no crece.
- **Conteos en `deleteCampaign`.** Los tres conteos (variantes, pedidos y gastos TEST/DEMO) se hacen uno tras otro y no con `Promise.all`, para no lanzar consultas en paralelo sobre la misma conexión de la transacción (el aviso de `pg` sobre `client.query()` concurrente).
- **Texto del aviso de archivada.** Con `canWrite`, termina en «…restaurarla como borrador o eliminarla si no tiene datos reales» solo si `deletable` es verdadero, y en «…o restaurarla como borrador» si no. Sin `canWrite` queda «Puedes registrar resultados.», aunque un VIEWER tampoco puede registrarlos. El texto es el que fija el diseño; podría ajustarse para lectores.
- **Variantes de una campaña archivada.** En una variante DRAFT no queda ninguna acción, así que no se dibuja el `div.mt-3`. En las aprobadas solo queda «Registrar resultados».
- **Paso 8 de la arquitectura (`npm run build`).** No se ha ejecutado, por la restricción de no bloquear el servidor de desarrollo.

## Comprobaciones (salida real)

```
npm run typecheck   → next typegen && tsc --noEmit · «✓ Types generated successfully», sin errores
npx eslint src tests scripts prisma → sin salida (0 errores, 0 avisos)
npx vitest run      → Test Files 30 passed (30) · Tests 286 passed (286) · ~39 s
npx vitest run tests/campaigns.test.ts → Tests 14 passed (14) (7 anteriores + 7 nuevas)
```

Avisos: la ejecución completa de Vitest muestra 6 `DeprecationWarning` de `pg` («Calling client.query() when the client is already executing a query is deprecated…»). Ninguno sale de `tests/campaigns.test.ts`: ejecutado por separado, ese archivo da 0 avisos. Vienen de otros módulos y ya estaban antes de este cambio.

## Comprobación visual (`capturas-dev/`)

Capturas con la cuenta de demostración (propietario), servidor en marcha, sin errores de JavaScript ni respuestas HTTP incorrectas:

- `escritorio_campanas.png`: «Sin archivar», barra «Con las marcadas: Archivar · Eliminar», casillas y acciones por fila «Archivar · Eliminar» en el borrador.
- `escritorio_campanas_status_ARCHIVED.png`: estado vacío «Sin resultados», sin cambios.
- `movil_campanas.png`: a 390 px solo se ven la casilla, Campaña y Estado. `scrollWidth` de la tabla = `clientWidth` = 356 px, así que no hay desplazamiento horizontal. El filtro «Sin archivar» se ve completo.
- `escritorio_campanas_cmvg3drjf00aklwhxkw0vhdkf.png` y `movil_…`: ficha del borrador, con la tarjeta «Estado» (Marcar como activa · Archivar), separador, «Eliminar campaña» en rojo y la ayuda.
- `movil_paginas.png` y `movil_embudos.png`: las listas hermanas con `RowCheckbox`, sin cambio visual.

**No capturado:** la demo solo tiene una campaña, en borrador. Para no modificar datos de la demo no se ha archivado ni activado nada, así que faltan las capturas de la ficha archivada (Notice amarillo, «Restaurar como borrador», variantes sin acciones), de una ficha con motivos de bloqueo y de una lista con campañas activas o terminadas.

## Qué debe revisar QA con más cuidado

1. **Ficha archivada y ficha con motivos**, con datos TEST propios: el `Notice` amarillo, «Restaurar como borrador» con su confirmación, la lista «No se puede eliminar:» y el texto «Seguirá archivada…». No hay capturas (ver arriba).
2. **Eliminar desde la ficha**: tras confirmar, redirige a `/campanas`. Si entre medias llega un dato REAL, el error se muestra en la tarjeta sin redirigir.
3. **Casilla «marcar todas» en móvil**: la zona ampliada (40 px) sobresale 2 px por arriba y por abajo de la cabecera (`h-9`, 36 px). Hay que comprobar que el contenedor `table-scroll` no la recorta de forma visible ni crea desplazamiento vertical. En las filas no pasa: medido 40 × 42 px.
4. **`confirmOne` en Páginas y Embudos**: con 1 y con 2 o más marcadas, el texto debe ir en singular y en plural respectivamente. Con 0 marcadas no hay diálogo (comportamiento anterior).
5. **Acciones por fila**: ACTIVE y PAUSED no tienen ninguna, COMPLETED solo «Archivar», DRAFT «Archivar · Eliminar» y ARCHIVED «Restaurar · Eliminar».
6. **Atribución pública** (`funnels/analytics.ts`): sigue asignando eventos a campañas archivadas. Está fuera de alcance, pero un evento REAL que llegue a una archivada impedirá borrarla. Es lo esperado.
