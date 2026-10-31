# Pruebas

## 1. Comprobaciones antes de cerrar un cambio

```bash
npm run typecheck                       # next typegen + tsc --noEmit
npx eslint src tests scripts prisma     # lint
npx vitest run                          # pruebas
npm run build                           # compilación de producción
```

`npm run check` ejecuta las tres primeras.

## 2. Base de datos de pruebas

- Las pruebas usan `DATABASE_URL_TEST`. La configuración se niega a arrancar si esa variable coincide con `DATABASE_URL`, porque **el esquema de pruebas se borra y se recrea en cada ejecución** (`tests/global-setup.ts`).
- Los archivos de prueba se ejecutan en secuencia (`fileParallelism: false`) porque comparten base de datos. Cada prueba crea sus propias organizaciones con `createTestTenant()` y `addMember()`, de `tests/helpers.ts`.
- Las pruebas fuerzan `AI_DEFAULT_PROVIDER=mock`: no llaman a proveedores reales y no gastan dinero.
- `server-only` se sustituye por un módulo vacío (`tests/stubs`).

## 3. Qué cubren las pruebas

| Archivo | Cobertura |
|---|---|
| `permissions.test.ts` | Matriz de permisos y aislamiento entre organizaciones. |
| `auth.test.ts` | Registro, organización inicial y sesiones. |
| `products`, `offers`, `research`, `sales-pages` | Validación, versionado, aprobaciones, publicación y separación hecho / inferencia / hipótesis. |
| `products.test.ts` (además) | Rentabilidad con `Decimal` (margen, comisión de pago, publicidad por venta, variantes), alertas de stock, coste del proveedor comprobado o caducado, orden por margen, proveedor y abastecimiento, enlaces al proveedor y edición de variantes. |
| `ai.test.ts`, `agents.test.ts` | Selección de proveedor, cálculo de costes (sin tarifas inventadas), límites, reintentos y reglas de negocio de las salidas, y la copia de las instrucciones del código como versión inactiva. |
| `crm`, `conversations` | Duplicados, consentimientos, etapas, seguimientos y simulador. |
| `finance.test.ts` | Pedidos, pagos, devoluciones, gastos y fórmulas de rentabilidad. |
| `campaigns.test.ts` | UTM, variantes, activación, resultados y atribución. |
| `jobs.test.ts` | Cola: deduplicación, prioridades, reintentos, tiempo límite, cancelación, recuperación y programaciones. Incluye la redacción de un embudo completo con el proveedor de prueba y el contexto del embudo que recibe cada página. |
| `admin.test.ts` | Configuración, miembros (último propietario), tarifas, auditoría y estado de integraciones sin revelar claves. |
| `funnels.test.ts` | Reglas de captación, plantillas, diseño, UTM, límite de solicitudes, embudos (crear, añadir, mover, quitar), siguiente paso público, captación (consentimiento, campo trampa, contacto existente, modo prueba, límite por email) y métricas REAL / TEST. Incluye la edición de secciones, el duplicado de páginas y el copywriter en captación sin oferta (listas y botones, sin tocar enlaces ni secciones de oferta), y el lanzamiento: plantillas recomendadas por tipo de producto, enlace de pago solo `https`, campaña y redacción en cola sin dejar nada a medias, la lista y la solicitud de publicación en bloque respetando la aprobación, y el duplicado de embudos para el mismo u otro producto (sin reutilizar enlace de pago, imágenes ni oferta ajenos, con textos para revisar). |
| `account.test.ts` | Mi cuenta: cambio de nombre auditado, validación de contraseña, cambio de organización solo entre las propias, saludo según la hora y resumen del espacio de trabajo en la zona horaria de la organización. |
| `sales-page-view.test.ts` | Render de todos los tipos de sección: el texto se escapa, se bloquean enlaces `javascript:` y medios no permitidos, y se usan el formulario real y el resolvedor de enlaces. |
| `suppliers.test.ts` | Proveedores: alta, edición, validación de web, país y plazos, nombre único sin distinguir mayúsculas, permisos, aislamiento entre organizaciones y borrado solo sin productos. |
| `product-images.test.ts` | Almacenamiento local: claves sin recorrido de rutas ni rutas absolutas, sin sobrescribir, sin el nombre original en disco y `FILE_STORAGE_DIR` con `.local/uploads` por defecto. |
| `product-images-service.test.ts` | Imágenes: tipo detectado por la firma (JPEG, PNG, WebP; SVG y HTML rechazados), límite de 5 MB, cabeceras al servir, entrega solo a la organización dueña, URLs externas `https` sin descargarlas, imagen principal, borrado y máximo de 10 con subidas simultáneas. |
| `http-guards.test.ts` | Guardas de los Route Handlers: mismo origen, límite y tipo del cuerpo (411, 413, 415) y errores sin detalles internos. |
| `product-history-sales.test.ts` | Historial de precio y coste desde la auditoría (lista blanca de campos, actores sin filtrar nombres ajenos) y ventas del producto con REAL y TEST separados, sin cancelados y aisladas por organización. |
| `product-listing.test.ts` | Listado: filtros, ordenaciones, alertas de stock, duplicado (sin copiar imágenes subidas) y exportación CSV (aislamiento, auditoría, celdas con fórmula neutralizadas y números como números). |
| `csv.test.ts` | Formato CSV: BOM, separador `;`, comillas y neutralización de fórmulas solo en celdas de texto. |

Último resultado registrado (2026-10-24): 25 archivos y 219 pruebas superadas.

## 4. Aviso conocido

Durante las pruebas aparece este aviso de `pg`:

```
DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated
```

Lo provoca el adaptador de Prisma con pg 8.23, no el código de la aplicación. Hay que vigilarlo antes de actualizar a pg 9.

## 5. Pruebas manuales contra el servidor de desarrollo

Los scripts auxiliares en `.local/` (ignorada por Git) se ejecutan así:

```bash
NODE_OPTIONS="--conditions=react-server" npx tsx --tsconfig tsconfig.json .local/<script>.mts
```

Solo deben crear datos marcados como TEST. Para las peticiones HTTP, inicia sesión en el navegador o usa `curl` con un archivo de cookies propio, fuera del repositorio.
