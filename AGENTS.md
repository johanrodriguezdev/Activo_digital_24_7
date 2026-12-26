<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Guía para asistentes de código

AI Revenue OS es un monolito modular con Next.js 16, Prisma 7 y PostgreSQL. La interfaz y la documentación están en español: mantén los textos nuevos en español.

## Reglas innegociables

- **Nunca** leas, imprimas ni copies el contenido de `.env` ni de otros archivos de secretos. Para saber si una clave existe, comprueba si la variable está definida, nunca su valor.
- No toques el PostgreSQL del sistema (puerto 5432). El proyecto usa su propio clúster en el puerto 5433 (`npm run db:*`).
- No inventes tarifas de IA, métricas, testimonios, descuentos ni resultados de pruebas. Sin datos, muestra «desconocido» e indica qué falta.
- Los agentes no aprueban, no publican, no envían mensajes y no gastan dinero por iniciativa propia.
- Las acciones de riesgo 3 exigen aprobación humana, salvo en una organización con un solo miembro y el modo dueño único activo: ahí la aprobación la concede la regla del dueño (`sole-owner:v1`), auditada, según los interruptores por tipo de acción y el tope mensual de gasto en COP. Con más de un miembro, la aprobación sigue siendo humana. La regla es código determinista en `approvals/requests.ts`; nunca la decide un modelo.
- No desactives reglas de seguridad ni elimines pruebas para que pasen las comprobaciones.
- Pide autorización antes de cambios destructivos o migraciones irreversibles.

## Arquitectura en breve

- `src/app/**` contiene páginas y Server Actions. Nunca usa Prisma directamente: llama a servicios de `src/server/modules/*`.
- Cada servicio recibe un `TenantContext`, filtra por `organizationId`, valida con Zod (`parseInput`), comprueba permisos (`assertCan`) y audita las escrituras en la misma transacción (`audit(ctx, …, tx)`).
- Las solicitudes de aprobación se crean con `requestApproval(ctx, input, tx, { handler })`; la política del dueño único (`organizations/sole-owner-policy.ts`) decide si se resuelven en la misma transacción.
- El Centro de mando (`command-center/service.ts`) y el motor (`workflows/engine.ts`) coordinan a los agentes; cada agente de paso está en `workflows/agents/` (ADR-013).
- Flujo de una Server Action: `requireTenant()` → `runAction(formData, fn)` → `formToObject` → `revalidatePath`.
- Particularidades de Next 16:
  - El middleware está en `src/proxy.ts`.
  - `params` y `searchParams` son Promises.
  - `cacheComponents: false` (ADR-008).
  - No uses `Date.now()` durante el renderizado (regla `react-hooks/purity`): calcula la hora en el servicio.
- El dinero usa `Decimal` (`@/lib/money`), nunca flotantes.
- Los datos llevan `dataOrigin` REAL / TEST / DEMO, y los paneles los mantienen separados.

## Comandos

```bash
npm run typecheck && npx eslint src tests scripts prisma && npx vitest run   # antes de cerrar cualquier cambio
npm run app                # base de datos, aplicación y agentes a la vez
npm run build
npm run worker -- --once
```

Los scripts de prueba manual se ejecutan con `NODE_OPTIONS="--conditions=react-server" npx tsx --tsconfig tsconfig.json .local/<script>.mts` y solo deben tocar datos TEST. Las pruebas usan su propia base de datos (`DATABASE_URL_TEST`), que se recrea en cada ejecución.

## Añadir una tarea en segundo plano

1. Registra el tipo en `src/server/modules/jobs/registry.ts`, con payload Zod, permiso y valores por defecto.
2. Añade una prueba en `tests/jobs.test.ts`.
3. No hay ejecución de código arbitrario: solo pueden ejecutarse los tipos del catálogo.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
