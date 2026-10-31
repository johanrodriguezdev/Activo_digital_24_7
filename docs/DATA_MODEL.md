# Modelo de datos

La fuente de verdad es [`prisma/schema.prisma`](../prisma/schema.prisma). Las migraciones versionadas están en `prisma/migrations/`; la lista está en la sección 4. Este documento explica cómo se organiza el modelo y qué reglas sigue.

## 1. Reglas generales

| Regla | Detalle |
|---|---|
| Aislamiento por organización | Toda tabla de negocio tiene `organizationId`. Los servicios filtran siempre por la organización de la sesión; nunca por un id recibido del navegador sin comprobar a quién pertenece. |
| Identificadores | `cuid()`, no secuenciales. |
| Importes | `Decimal(14,2)` junto a su moneda. Nunca `Float`. |
| Costes de IA | `Decimal(12,6)` en USD, separados de los importes del negocio. |
| Origen del dato | `dataOrigin` (`REAL`, `TEST` o `DEMO`) en las entidades comerciales: Company, Contact, Lead, Interaction, Conversation, Order, Payment, Refund, Expense, ValidationExperiment y AnalyticsEvent. Los paneles solo suman `REAL`; `TEST` y `DEMO` se muestran aparte. |
| Contenido simulado | Un campo `simulated` marca lo que generó el proveedor simulado: AgentRun, OfferVersion, SalesPage (por sección), ContentVariant y Message. |
| Estimaciones | Los gastos tienen `isEstimate`; no entran en el beneficio. |
| Fechas | `createdAt` y `updatedAt` en las tablas editables; en UTC. |

## 2. Grupos de tablas

| Grupo | Tablas | Notas |
|---|---|---|
| Autenticación (Better Auth) | User, Session, Account, Verification | Contraseñas con hash en `Account`; nunca en texto plano. |
| Organización | Organization, Membership, AuditLog | Organization guarda la configuración: zona horaria, moneda, presupuestos de IA y si publicar requiere aprobación. Membership tiene el rol (OWNER, ADMIN, MEMBER o VIEWER). AuditLog registra actor, acción, entidad, riesgo y metadatos sin secretos. |
| Productos | ProductCategory, Supplier, Product, ProductFeature, ProductVariant, ProductAsset, ProductSupplierLink | `unitCost` y `price` por producto y variante. Product guarda además cómo se abastece (`sourcing`: propio, dropshipping, bajo pedido o digital), la referencia del proveedor, el plazo de entrega en días, el país de envío, el umbral de stock bajo, la comisión de pago (%) y el coste de publicidad por venta, y cuándo se comprobó el coste del proveedor (`supplierCostCheckedAt`). Supplier añade país, web y plazo por defecto. ProductAsset guarda la imagen subida (`storageKey`) o una URL externa `https` (`externalUrl`), con texto alternativo y orden (`position`). ProductSupplierLink son los enlaces al producto en la web del proveedor; cuelga del producto y se borra con él. |
| Investigación | Research, ResearchSource, ResearchFinding, Competitor, ValidationExperiment | Cada hallazgo tiene un tipo (hecho, inferencia o hipótesis), una confianza y su fuente. |
| Ofertas | Offer, OfferVersion, OfferExperiment | Las versiones son inmutables; `currentVersionId` apunta a la vigente. |
| Aprobaciones | Approval | Sirve para cualquier entidad (`entityType` y `entityId`) e indica el riesgo. Un humano decide. |
| Agentes e IA | AgentPromptVersion, AgentRun, AiUsage, ModelPricing | AgentRun guarda la entrada, la salida validada, el estado y el coste. AiUsage tiene un registro por intento. ModelPricing es único por organización, proveedor y modelo, e incluye `verifiedAt` y `sourceUrl`. |
| Páginas de venta | SalesPage, SalesPageSection, SalesPageFlow | La URL pública es `/p/<organización>/<slug>`, y solo se muestran las publicadas. `kind` (SALES, OPTIN o THANK_YOU) fija las reglas de publicación. `design` (JSON validado con Zod) guarda tema, acento, tipografía y ancho. También hay título y descripción SEO y la imagen para redes (`ogImageUrl`). El contenido de cada sección (JSON) incluye `reviewWarnings`: avisos del revisor de afirmaciones (máx. 10), que se borran cuando una persona guarda la sección. SalesPageFlow es el flujo «Crear embudo con IA» de un producto: `status` (`SalesPageFlowStatus`: QUEUED, RUNNING, WAITING_APPROVAL, SUCCEEDED, FAILED, CANCELLED), `steps` (JSON validado con Zod: oferta, aprobación, embudo, diseño, redacción y revisión; los flujos anteriores sin paso «embudo» se leen con ese paso omitido y crean una sola página; el paso «embudo» guarda en `value` la plantilla elegida), `simulated`, `error`, y la oferta y la página que crea (`offerId`, `salesPageId`, SetNull; con embudo, `salesPageId` es su página principal). Se borra con el producto; solo hay un flujo activo por producto (bloqueo consultivo al iniciarlo). |
| Embudos | Funnel | Es una secuencia ordenada de páginas: cada página tiene `funnelId` y `funnelStep`, y solo puede estar en un embudo. El embudo no se publica: cada página sigue su propia aprobación. Se archiva, no se borra. |
| Límites de solicitudes | RateLimitBucket | Contadores de ventana fija. La clave es un HMAC: no se guardan IP ni emails en claro. La limpieza diaria borra los caducados. |
| CRM | Company, Contact, Consent, Lead, Interaction, CrmTask | Consent registra la finalidad, la fecha y quién lo anotó. Lead recorre las etapas del embudo. |
| Conversaciones | Conversation, Message | Hoy solo hay simulador; el canal queda preparado. |
| Finanzas | Order, OrderItem, Payment, Refund, Expense | El envío se registra en el pedido. OrderItem copia el precio y el coste unitario del momento de la venta. |
| Campañas | Campaign, ContentVariant, AnalyticsEvent | El presupuesto es solo informativo: no se gasta nada. Los eventos tienen UTM y, si ocurren en un embudo, su `funnelId`. Las páginas públicas registran `page_view`, `cta_click` y `lead_submit`. |
| Tareas | Job, ScheduledTask | Job es la cola en PostgreSQL. Los trabajos de sistema tienen `organizationId` nulo. |
| Integraciones | Integration | Solo guarda configuración no secreta y el estado. |

## 3. Borrado y relaciones

- **Cascade** (65 relaciones): al borrar una organización se borran todos sus datos. Lo mismo pasa con los hijos directos (secciones, versiones, líneas de pedido…).
- **SetNull** (40): las referencias opcionales, como la oferta de una campaña o el autor de un registro, quedan vacías sin perder el registro.
- **Restrict** (2): no se puede borrar un producto que tenga ofertas o páginas de venta.
- La aplicación casi no borra datos: productos, ofertas y campañas se **archivan**. Solo se borran:
  - registros auxiliares (fuentes, hallazgos, competidores, variantes, gastos, tarifas, programaciones, miembros);
  - el contacto descartado al fusionar duplicados;
  - en la limpieza diaria: las sesiones y verificaciones caducadas y los trabajos terminados hace más de 30 días.

  Cada borrado hecho por una persona queda en la auditoría.

## 4. Índices y unicidad

- La mayoría de los índices empiezan por `organizationId`, porque todas las consultas filtran por organización.
- Restricciones de unicidad destacadas:
  - Membership (organización y usuario);
  - SalesPage (organización y slug);
  - ModelPricing (organización, proveedor y modelo);
  - Integration (organización, tipo y proveedor);
  - Job: `idempotencyKey` es único y lleva como prefijo la organización (o `system`). Sin clave, la deduplicación se hace con un bloqueo consultivo al encolar (ver ADR-009).

Migraciones:

- `20261018210413_init`.
- `20261019020355_funnels_and_page_design`: solo añade valores de `SectionType`, columnas con valor por defecto o nulas y las tablas Funnel y RateLimitBucket.
- `20261024223431_products_sourcing_media`: solo añade. El tipo `ProductSourcing`; columnas nulas en Product y Supplier; `altText`, `externalUrl` y `position` (por defecto 0) en ProductAsset; la tabla ProductSupplierLink y los índices `ProductSupplierLink(productId)` y `ProductAsset(productId, position)`. No modifica ni borra datos existentes.

  Para revertirla (borra los datos de esas columnas y requiere autorización; haz antes una copia de seguridad). El mismo SQL está en `down.sql`, junto a la migración; Prisma no lo ejecuta. Los archivos subidos en `FILE_STORAGE_DIR` no se borran con él:

  ```sql
  DROP TABLE "ProductSupplierLink";
  DROP INDEX "ProductAsset_productId_position_idx";
  ALTER TABLE "ProductAsset" DROP COLUMN "altText", DROP COLUMN "externalUrl", DROP COLUMN "position";
  ALTER TABLE "Supplier" DROP COLUMN "country", DROP COLUMN "defaultLeadTimeMaxDays", DROP COLUMN "defaultLeadTimeMinDays", DROP COLUMN "website";
  ALTER TABLE "Product" DROP COLUMN "adCostPerSale", DROP COLUMN "leadTimeMaxDays", DROP COLUMN "leadTimeMinDays", DROP COLUMN "lowStockThreshold", DROP COLUMN "paymentFeePct", DROP COLUMN "shipsFromCountry", DROP COLUMN "sourcing", DROP COLUMN "supplierCostCheckedAt", DROP COLUMN "supplierSku";
  DROP TYPE "ProductSourcing";
  DELETE FROM "_prisma_migrations" WHERE migration_name = '20261024223431_products_sourcing_media';
  ```

## 5. Cambiar el modelo

1. Edita `schema.prisma`.
2. Ejecuta `npx prisma migrate dev --name <cambio>` y revisa el SQL generado.
3. Si la migración borra columnas o datos, **detente y pide autorización**. En producción, haz antes una copia de seguridad.
4. Actualiza este documento y añade pruebas.
