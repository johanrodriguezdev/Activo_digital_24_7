# Arquitectura

## 1. Visión general

**Monolito modular** en un único repositorio y un único proceso web, más un proceso *worker* para tareas en segundo plano que comparte el mismo código y la misma base de datos.

```
┌───────────────────────────── Navegador ─────────────────────────────┐
│  Páginas React (Server Components) + formularios (Server Actions)    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTTPS (en producción)
┌───────────────────────────────▼──────────────────────────────────────┐
│ Next.js (proceso web)                                                │
│  src/app/        rutas, páginas, server actions (capa de interfaz)   │
│  src/server/     servicios de dominio (la lógica vive aquí)          │
│    auth, tenancy, permissions, audit, ai/, integrations/             │
│    modules/{products,suppliers,research,offers,sales-pages,crm,      │
│             conversations,finance,campaigns,approvals,agents,jobs,   │
│             dashboard,organizations,admin,catalog}                   │
│  src/server/db.ts  → Prisma Client                                   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
┌──────────────────────┐   ┌────▼─────────────┐   ┌─────────────────────┐
│ Worker (npm run      │──▶│ PostgreSQL       │◀──│ Proveedores de IA   │
│ worker): cola de     │   │ (datos + cola de │   │ (simulado, OpenAI-  │
│ tareas y programadas │   │ tareas)          │   │ compatible, Claude) │
└──────────────────────┘   └──────────────────┘   └─────────────────────┘
```

### Reglas de capas

1. `src/app` **no** accede a Prisma directamente: llama a servicios de `src/server/modules/*`.
2. Cada función de servicio recibe un `TenantContext` (`userId`, `organizationId`, `role`) y filtra por `organizationId`. Así se impide el acceso horizontal entre organizaciones.
3. Las entradas se validan con Zod en el servicio (no solo en el formulario).
4. Los agentes de IA no llaman a herramientas. Reciben una entrada tipada y devuelven una salida validada, y es el servicio que los invoca quien decide qué guardar, con sus propias comprobaciones de permisos y de riesgo.
5. Los cálculos financieros son funciones puras en `modules/finance/calculations.ts`, probadas de forma aislada. La rentabilidad por producto (comisión de pago, publicidad por venta, punto de equilibrio) también es pura, en `modules/products/calculations.ts`.
6. Los Route Handlers se usan solo cuando una Server Action no sirve: subir archivos (límite de cuerpo propio), servir archivos y descargar el CSV. Pasan por las guardas de `src/server/http.ts` y llaman a servicios igual que las acciones (ver SECURITY_MODEL §4 quater).

## 2. Stack

| Capa | Elección | Motivo |
|---|---|---|
| Lenguaje | TypeScript (estricto) | Tipos de extremo a extremo. |
| Web | Next.js 16 (App Router) + React 19 | Un solo proyecto para UI y servidor; Server Actions con protección de origen. |
| Estilos | Tailwind CSS 4 + componentes propios accesibles | Sin dependencia pesada de librería de componentes; se pueden añadir piezas de Radix si hacen falta. |
| Base de datos | PostgreSQL 17 (clúster local propio) | Relacional, transacciones, `FOR UPDATE SKIP LOCKED` para la cola. |
| ORM | Prisma 7 con `@prisma/adapter-pg` | Migraciones versionadas, tipos generados. |
| Validación | Zod 4 | Esquemas compartidos entre formularios, servicios y salidas de IA. |
| Autenticación | Better Auth (email + contraseña) | Solución mantenida, sesiones en BD, cookies httpOnly, limitación de solicitudes, verificación de origen. |
| Pruebas | Vitest (unitarias e integración contra BD de pruebas) | Rápido, compatible con TS/ESM. |
| Tareas | Cola propia en PostgreSQL + worker con `tsx` | Sin Redis ni servicios adicionales. |
| IA | Interfaz `AiProvider`: SDK oficial para Anthropic y `fetch` para las API compatibles con OpenAI | Proveedores intercambiables, con el simulado por defecto (ADR-006). |

## 3. Estructura de carpetas

```
prisma/              schema.prisma, migrations/, seed.mts (datos DEMO opcionales)
scripts/             db.mjs (PostgreSQL local), setup.mjs (primer arranque), worker.mts
src/proxy.ts         redirección a /login sin cookie de sesión (Next 16: antes "middleware")
src/app/             rutas: (auth)/, (app)/ (área privada), p/ (páginas públicas), api/auth;
                     Route Handlers: api/productos/[id]/imagenes (subida), api/archivos/[assetId]
                     (entrega de archivos) y (app)/productos/exportar (CSV)
src/components/      componentes de interfaz reutilizables
src/lib/             utilidades sin acceso a servidor (formato, etiquetas en español)
src/generated/       cliente de Prisma generado (no se edita)
src/server/          lógica de servidor ("server-only")
  auth.ts            configuración de Better Auth
  tenancy.ts         TenantContext a partir de la sesión
  permissions.ts     matriz de permisos
  audit.ts           registro de auditoría
  actions.ts         utilidades de Server Actions (runAction, formToObject)
  http.ts            guardas de los Route Handlers que escriben (mismo origen, tamaño, errores)
  ai/                interfaz AiProvider, adaptadores, costes y límites
  integrations/      contratos de email, mensajería, pagos, tienda, archivos y analítica;
                     storage/ es el único adaptador: archivos en disco local (FILE_STORAGE_DIR)
  modules/<módulo>/  servicios de dominio
tests/               pruebas de integración contra la base de datos de pruebas
docs/                documentación
```

## 4. Multiempresa

- `Organization` y `Membership` (rol por organización: OWNER, ADMIN, MEMBER, VIEWER).
- Al registrarse, cada usuario obtiene su propia organización como OWNER.
- La organización activa se guarda en una cookie firmada por la sesión; el servidor siempre verifica la membresía antes de usarla.
- Todas las tablas de negocio tienen `organizationId` indexado y relaciones con `onDelete` explícito.
- Futuro: políticas RLS de PostgreSQL como segunda barrera (documentado en `SECURITY_MODEL.md`).

## 5. Agentes de IA

- **Agentes**:
  - de modelo: investigador de mercado, analista de oportunidades, estratega de ofertas, redactor, recomendador de embudo, diseñador de páginas, revisor de afirmaciones, asistente de campañas (v3, 2026-11-09: con `adKit: true` añade el anuncio gancho de 3 hooks), clasificador de compradores, asistente de ventas, asistente de seguimiento, redactor de secuencias de seguimiento (`followup-sequence`, 2026-11-09: 5 mensajes posventa en borrador), estratega de ofertas complementarias (`offer-complements`, 2026-11-09: order bump, upsell y downsell con precio propuesto y sus dos páginas cortas), analista de resultados y buscador de productos (`product-scout`, 2026-11-08: valora PAS, demostración y riesgos de candidatos de Dropi; el margen, el total y la clasificación los calcula `catalog/scoring.ts`);
  - el coordinador.

  El analista de resultados está definido y probado, pero aún no tiene un botón en Analítica.
- **Definición en código** (`src/server/modules/agents/definitions/*`). Cada agente declara:
  - clave, nombre y propósito;
  - esquemas de entrada y salida (Zod);
  - límites de tokens, tiempo y reintentos;
  - nivel de riesgo, y si su salida requiere revisión.
- **Instrucciones versionadas** en `AgentPromptVersion`:
  - Si la organización no tiene ninguna versión activa, se crea la del código. Hoy el copywriter va por la versión 4: la 2 añadió listas, textos de botón y tipo de página; la 3, el contexto del embudo (paso, total y tipo del paso siguiente), y la 4, el botón de compra de la sección de precio. El recomendador de embudo va por la 2 (respeta el embudo elegido por una persona en «Lanzar embudo») y el diseñador de página por la 5 (diseña cada página del embudo, también la de gracias, con su paso). El resto de agentes va por la 1. En estos dos agentes las reglas también viven en código (`normalize` y `check`), así que se aplican aunque la organización conserve instrucciones anteriores.
  - Una organización que ya tenga activa una versión anterior la conserva. La salida admite el formato antiguo, y para usar las instrucciones nuevas hay que crearlas y activarlas desde Agentes.
  - Desde Agentes se crean versiones nuevas y se activa una.
  - Las reglas de seguridad las añade siempre el ejecutor y no se pueden editar.
- **Ejecutor** (`runner.ts`), paso a paso:
  1. Comprueba permisos, la tarifa, los presupuestos y el límite por hora.
  2. Crea el `AgentRun`.
  3. Llama al proveedor con tiempo límite y reintentos propios.
  4. Valida la salida con Zod y con las reglas de negocio.
  5. Registra un `AiUsage` por intento, con su coste.

  Nunca ejecuta código ni accede a secretos.
- **Coordinador** (`coordinator.ts`):
  - Ejecuta flujos fijos (una lista de pasos predefinida), con un máximo de pasos.
  - Sin recursión: los agentes no se llaman entre sí.
- **Datos no confiables** (textos de usuarios, páginas web, mensajes de prospectos) se pasan delimitados y marcados como datos, nunca como instrucciones.

## 6. Cola de tareas

Ver ADR-009. Resumen:

- La cola es la tabla `Job`. El worker (`npm run worker`) reclama trabajos con `FOR UPDATE SKIP LOCKED` y ejecuta el manejador registrado para su tipo en `jobs/registry.ts`.
- Registra la duración, los errores y los intentos.
- Reintenta con espera exponencial: 30 s, 60 s… hasta un máximo de 1 h.
- Recupera los trabajos bloqueados por un worker caído.
- `ScheduledTask` define tareas recurrentes, que el worker encola.
- Cada día encola `system.cleanup`.
- `sales-page.flow` (flujo «Embudo con IA») tiene 900 s de tiempo máximo (`sales-page-flow/budget.ts`). Antes de cada paso calcula su peor caso con los límites de los agentes; si no cabe en lo que queda (menos 60 s de margen), el flujo vuelve a la cola y lo continúa otra tarea («relevo», auditado como `sales_page_flow.relay`).
- Desde 2026-11-09 el flujo tiene 8 pasos: tras «Campaña» (que guarda el anuncio gancho en `Campaign.adKit` con la misma llamada al asistente) viene «Seguimiento» (`sequence`), que guarda una `FollowUpSequence` en borrador (módulo `followup-sequences`). Los flujos guardados con 5, 6 o 7 pasos se leen con los pasos nuevos omitidos si ya terminaron (`readSteps`). Nada de esto se publica ni se envía (ver `SECURITY_MODEL.md`, sección 7).
- Desde 2026-11-09 (fase 4) el flujo tiene 9 pasos: tras «Seguimiento» viene «Ofertas complementarias» (`extras`). Una ejecución de `offer-complements` (peor caso 240,5 s) y, en una transacción, 3 filas `ComplementaryOffer` en borrador (módulo `offers/complementary.ts`, reglas puras en `offers/complementary-rules.ts`), las páginas `UPSELL` y `DOWNSELL` (plantillas `upsell` y `downsell`, `offerId: null`, enlazadas por `ComplementaryOffer.salesPageId`) insertadas tras la de venta con `funnels.insertComplementSteps`, y el paso marcado; después, una solicitud `offer.approve` por oferta en su propia transacción. El precio de esas páginas se pinta desde `approvedPrice` (`complementPriceFacts`). `nextFunnelStep` salta el downsell salvo desde el upsell. Los flujos de 8 pasos se leen con `extras` omitido si terminaron. Si hubiera que revertir la migración, la tabla y sus dos tipos se pueden borrar; los valores `UPSELL`, `DOWNSELL` y `DECLINE` de los enums existentes quedan sin uso (son inocuos).

## 7. Registros de decisiones técnicas (ADR)

### ADR-001 — Monolito modular en Next.js
- **Alternativas**: (a) Next.js monolito; (b) Next.js + API separada (NestJS/Express); (c) microservicios.
- **Ventajas de (a)**: un despliegue, un repositorio, tipos compartidos, menor coste operativo.
- **Costes de (a)**: el proceso web y el worker escalan juntos (aceptable en el MVP).
- **Decisión**: (a). Se separará solo si una carga concreta lo justifica.

### ADR-002 — Prisma 7 como ORM
- **Alternativas**: Prisma, Drizzle, Kysely/SQL.
- **Decisión**: Prisma (preferencia del encargo; migraciones y tipos maduros). Para la cola se usa SQL parametrizado (`$queryRaw`) donde Prisma no expresa `SKIP LOCKED`.

### ADR-003 — PostgreSQL local con binarios ya instalados
- **Alternativas**: (a) usar el servicio PostgreSQL 17 existente; (b) Docker; (c) clúster propio con los binarios de PostgreSQL ya instalados; (d) PGlite embebido.
- **Nota**: el clúster se creó con los binarios de PostgreSQL 17 (`.local/pgdata/PG_VERSION` = 17). `scripts/db.mjs` detecta la versión instalada o usa `PG_BIN`.
- **Motivos**: (a) requiere credenciales de otros proyectos y mezcla datos; (b) Docker no está instalado; (d) no es el motor de producción y complica Prisma.
- **Decisión**: (c). `npm run db:init` crea el clúster en `.local/pgdata`, puerto 5433. Cualquier otro PostgreSQL sirve cambiando `DATABASE_URL`.

### ADR-004 — Better Auth para autenticación
- **Alternativas**: Auth.js v5 (lleva largo tiempo en beta), Better Auth, implementación propia de sesiones, servicio externo (Clerk/Auth0, con coste y dependencia).
- **Decisión**: Better Auth con adaptador Prisma, email/contraseña y sesiones en base de datos. Organizaciones y roles se gestionan con tablas propias para controlar el aislamiento.

### ADR-005 — Cola de tareas en PostgreSQL
- **Alternativas**: BullMQ + Redis, pg-boss, n8n, cola propia.
- **Decisión**: cola propia, con pruebas, para no añadir Redis ni dependencias. Si crece, migrar a pg-boss es directo porque usa el mismo motor. Detalles en ADR-009.

### ADR-006 — Proveedores de IA intercambiables, simulado por defecto
- **Decisión**:
  - Anthropic usa el SDK oficial `@anthropic-ai/sdk`, con salida estructurada validada con Zod, pensamiento adaptativo y fallback de servidor.
  - Las API compatibles con OpenAI (OpenAI, DeepSeek, OpenRouter y Ollama) comparten un adaptador por `fetch`.
  - Si faltan credenciales, se usa `MockProvider`, y todas sus salidas se marcan como simuladas.
- **Motivo del SDK**: los tipos de salida estructurada y el manejo de errores del SDK son más fiables que reimplementarlos. Los reintentos se desactivan en el SDK (`maxRetries: 0`) y los gestiona el ejecutor, para que cada intento quede contabilizado.

### ADR-007 — Dinero como `Decimal(14,2)`
- **Decisión**: importes en `Decimal` en la BD y aritmética con `Prisma.Decimal` (sin errores de coma flotante). Cada importe tiene moneda; no se convierten monedas automáticamente (no se inventan tasas de cambio).

### ADR-008 — `cacheComponents: false` en Next.js 16
- **Contexto**: con `cacheComponents`, Next.js 16 obliga a separar lo dinámico (sesión, cookies, datos por organización) en límites de `Suspense` o a marcarlo con `"use cache"`. Casi todas las páginas privadas dependen de la sesión.
- **Decisión**: desactivarlo. Las páginas privadas se renderizan dinámicamente y los cambios se reflejan con `revalidatePath`.
- **Revisión**: reconsiderarlo si el rendimiento de las páginas públicas (`/p/...`) lo requiere.

### ADR-009 — Diseño de la cola de tareas
- **Catálogo cerrado**: solo se ejecutan los tipos registrados en `jobs/registry.ts`, con un esquema Zod para la carga y un manejador. No se ejecuta código arbitrario.
- **Deduplicación**:
  - Con `idempotencyKey`, la clave es única por organización, con prefijo de organización o `system`.
  - Sin clave, un bloqueo consultivo (`pg_advisory_xact_lock`) por organización y tipo impide encolar dos tareas iguales, con el mismo tipo y la misma carga, mientras una siga pendiente o en curso.
- **Ejecución**:
  - Se reclama con `FOR UPDATE SKIP LOCKED` y se aplican prioridad, tiempo límite por tipo y número de intentos.
  - La espera exponencial va de 30 s a 1 h.
- **Recuperación**: un trabajo bloqueado más allá de su tiempo límite más 60 s se devuelve a la cola o se marca fallido.
- **Contexto**: las tareas de organización corren con los permisos de quien las creó, y solo si sigue siendo miembro.
- **Errores**: solo se guarda el mensaje de los errores de negocio. De los demás se guarda solo el tipo.

### ADR-010 — Catálogo de Dropi con contrato no verificado (2026-11-08)
- **Módulo `catalog`**: los productos de Dropi entran como candidatos (`CatalogCandidate`), separados de `Product`, y solo pasan a ser productos con una importación explícita (persona) o la importación automática del modo dueño único (tarea, con doble comprobación de miembros).
- **Contrato aislado**: las rutas, cabeceras y nombres de campo de Dropi viven solo en `catalog/dropi-client.ts`, marcado «CONTRATO NO VERIFICADO». Se confirma con `.local/dropi-sondeo.mts` (solo lectura) y, si cambia, solo se corrige ese archivo.
- **Proveedor simulado** (`mock-provider.ts`): datos TEST deterministas para desarrollo y pruebas. Ninguna prueba llama a Dropi.

### ADR-011 — Modo dueño único en el módulo de aprobaciones (2026-11-08)
- **Política pura** en `organizations/sole-owner-policy.ts` (`evaluateAutoApproval`, tabla de interruptores) y **una sola comprobación de miembros** en `organizations/sole-owner.ts` (`getSoleOwnerStatus`, `getSoleOwnerMode`).
- **Núcleo de decisión compartido** en `approvals/resolve.ts` (`resolvePendingApproval`): lo usan `decideApproval` (persona) y la regla del dueño. El efecto se inyecta: `requestApproval(ctx, input, tx, { handler })`; `offers` pasa `applyOfferVersionDecision`, `sales-pages` pasa `applySalesPageDecision` y `offers/complementary` pasa `applyComplementaryOfferDecision` (`ComplementaryOffer:offer.approve`). Así no hay ciclo de importación ni registro global de manejadores.
- `submitOfferForApproval` y `requestPublish` dejan la entidad en `PENDING_APPROVAL` **antes** de pedir la aprobación, para que el manejador encuentre el estado esperado si la regla aprueba en la misma `tx`.
- Los ajustes se guardan con `updateSoleOwnerSettings` y un formulario propio en `/admin`, separado de `updateOrganizationSettings` (una casilla ausente valdría `false`).

## 8. Notas de mantenimiento

- `npm audit` (2026-10-18):
  - dependencias de producción: 0 vulnerabilidades;
  - herramientas de desarrollo: 5 altas, por `braces`/`micromatch` en la cadena de `eslint-config-next`. No se despliegan, y no se fuerza la actualización porque rompería ESLint.
- En las pruebas aparece el aviso de `pg` «client.query() when the client is already executing a query». Viene del adaptador de Prisma; hay que revisarlo antes de pasar a pg 9.
- Next.js 16 cambió APIs (`proxy.ts`, `params` como promesa). Antes de tocar código de Next, consulta `node_modules/next/dist/docs/` (ver `AGENTS.md`).

### ADR-012 — Router de modelos por clase de tarea (2026-12-24)
- **Decisión**: el router vive en `src/server/ai/router.ts` y amplía la capa `AiProvider` (ADR-006). Las rutas son datos por organización (`ModelRoute`), no nombres de modelo en el código.
- **Límites**: `runAgent` sigue siendo el único punto de ejecución; el respaldo respeta el presupuesto, la tarifa obligatoria y el número de intentos. No se usa el respaldo para esquivar el rechazo de un modelo.
- **Flujos**: los usa el Centro de mando (ADR-013).

### ADR-013 — Centro de mando y motor de lanzamientos (2026-12-26)
- **Pasos**: `research` → `copy` y `build` a la vez → `quality` (tras `build`) y `media` → `tech` → `review`. `quality` critica cada página, la hace reescribir hasta dos veces y devuelve preguntas para la persona sobre datos que faltan. La definición es pura (`workflows/definition.ts`) y cada agente de paso vive en su archivo (`workflows/agents/*`), con entrada y salida Zod que valida el motor.
- **Ejecución**: cada paso es una tarea `workflow.step`; al terminar encola los que quedan libres con una clave de idempotencia. `review` no se ejecuta nunca: lo resuelve una persona.
- **Constructor**: reutiliza `sales-page-flow`. Si el embudo lo continúa otra tarea o espera una aprobación, el paso queda en espera y `wakeWorkflowForFlow` lo reanuda. Si un paso del embudo falla, se repite solo una vez.
- **Coordinador**: el modelo elige una acción de una lista cerrada y el código la ejecuta. Crear, gastar y publicar exigen un botón de la persona. «Empezar» aprueba por adelantado la oferta a ese precio.
- **Gasto**: `TenantContext.spend` lleva el tope del lanzamiento hasta `runAgent`. Dos pasos en paralelo ven el mismo saldo, así que el tope puede rebasarse por el coste de una ejecución.
- **Conversación**: es un `Workflow` con clave `chat`; al empezar pasa a `launch-product`. La pantalla se actualiza por sondeo cada 3 s.
- **Medios**: el identificador de Replicate se guarda al crear la predicción para no pagar dos veces; si el proceso muere justo al pedirla, se marca como fallida con coste desconocido.
