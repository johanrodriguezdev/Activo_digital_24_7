# Requerimiento: Dropi, descubrir e importar productos ganadores

Integración con Dropi Colombia para descubrir, investigar, clasificar e importar productos ganadores. El proceso es automatizado, pero importar un producto exige aprobación humana.

## Contexto

El usuario vende por dropshipping con Dropi (dropi.co, cuenta de Colombia). Quiere que la app busque productos en el catálogo de Dropi, los investigue y los clasifique sin que él tenga que buscarlos a mano. Los productos elegidos pasarán después al flujo existente: investigación → oferta → «Crear embudo con IA» (`src/server/modules/sales-page-flow`).

## Alcance de esta fase

1. **Conexión con Dropi por organización.**
   - Se conecta con el **token de integración** de la tienda en Dropi. Nunca con usuario y contraseña, y nunca con scraping.
   - El token se guarda cifrado en reposo. Hay que crear una utilidad de cifrado AES-256-GCM con una clave maestra en una variable de entorno, por ejemplo `APP_ENCRYPTION_KEY`. Su valor no se lee ni se imprime.
   - La pantalla solo muestra si hay un token conectado y sus últimos 4 caracteres. Permite probar la conexión y desconectarla.
   - Solo lectura del catálogo: ningún pedido, pago ni escritura en Dropi.
2. **Adaptador de proveedor de catálogo**, con dos implementaciones:
   - **Simulado:** datos TEST deterministas para desarrollo y pruebas.
   - **Dropi:** cliente HTTP con timeout, reintentos limitados y User-Agent propio. La cabecera del token es configurable porque la documentación pública se contradice: puede ser `dropi-integration-key` o `Authorization: Bearer`. La URL base de Colombia también es configurable.

   Los endpoints y el mapeo de campos del cliente Dropi se consideran **no verificados** hasta ejecutar el script de sondeo, y el diseño debe aislarlos en un solo archivo.
3. **Script de sondeo de solo lectura** en `.local/`.
   - Con `DROPI_INTEGRATION_KEY` definido en `.env`, consulta el catálogo.
   - Imprime solo los **nombres y tipos** de los campos que devuelve, más 1 o 2 ejemplos sin datos personales.
   - No guarda nada. Sirve para confirmar el mapeo.
4. **Tarea en segundo plano `dropi.catalog-sync`**, registrada en `src/server/modules/jobs/registry.ts`.
   - Lleva payload Zod con filtros (categoría, texto, rango de precio y máximo de ítems), permiso y una prueba en `tests/jobs.test.ts`.
   - Trae productos a una zona de **candidatos**: un modelo nuevo, por ejemplo `SupplierCatalogItem` o `ProductCandidate`, con upsert idempotente por id externo. Los candidatos no son productos.
   - De cada candidato guarda: origen, id externo, nombre, descripción, imágenes (URL https), costo del proveedor, precio sugerido, stock, categoría, proveedor o bodega, datos en bruto validados y fecha de sincronización.
   - Los candidatos del simulado llevan `dataOrigin` TEST y los de Dropi, REAL. El dinero se maneja con `Decimal`.
   - Si la app ya tiene un mecanismo de programación, la tarea puede repetirse (por ejemplo, cada semana). Si no lo tiene, eso queda fuera de alcance y se anota.
5. **Agente nuevo `product-scout`** (buscador de productos), definido como los demás en `src/server/modules/agents/definitions`, con `defineAgent`, `mock`, `normalize` y `check`.
   - Puntúa cada candidato de 0 a 100 con criterios explícitos y desglosados:
     - Margen unitario real en COP: precio sugerido − costo − envío − costo esperado de las devoluciones contra entrega. Los supuestos de envío y de tasa de devolución son configurables por organización y se muestran como supuestos, no como datos.
     - Stock disponible.
     - Encaje con un ángulo PAS: un problema claro y demostrable.
     - Facilidad de demostración visual.
     - Riesgos: afirmaciones de salud o registro INVIMA, fragilidad, tallas, marca registrada o réplica, productos prohibidos en anuncios.
     - Señales de demanda, solo si hay fuente; si no, «desconocido».
   - Clasifica cada candidato como **GANADOR**, **PROMETEDOR** o **DESCARTAR**, con su justificación y la lista de datos que faltan.
   - No inventa ventas, tendencias ni métricas: sin dato, muestra «desconocido», como exige la regla del proyecto.
   - El margen se calcula en código, de forma determinista; no lo calcula el modelo.
6. **Pantalla «Productos › Descubrir»** (o similar).
   - Lista de candidatos con filtros por clasificación, puntuación, margen y categoría.
   - Detalle de cada candidato con el desglose de su puntuación.
   - Acciones:
     - «Analizar con IA»: encola la tarea, sin aprobación, porque solo lee y produce borradores.
     - «Descartar».
     - «Importar como producto»: crea un `Product` en DRAFT, de tipo PHYSICAL, con Dropi como proveedor (`Supplier`) y el vínculo al candidato. Queda auditado.
   - Importar exige una acción humana explícita. Ningún agente importa, publica, hace pedidos ni gasta.
7. **Reglas comunes.** Todo es multi-tenant, con `TenantContext`, `organizationId`, `parseInput`, `assertCan` y auditoría dentro de la transacción, como el resto de módulos. Los textos van en español. Hay pruebas del servicio, del agente (`mock` y `check`), del cifrado y de la tarea.

## Fuera de alcance

Crear pedidos en Dropi, sincronizar el stock de los productos ya importados, integraciones de anuncios (la Ad Library de Meta solo expone anuncios políticos fuera de la UE), compras o cualquier gasto.

## Restricciones

- La migración de Prisma debe ser **solo aditiva**: modelos o enums nuevos. Si algo no lo es, se pide autorización.
- No se lee ni se imprime `.env`.
