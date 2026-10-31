# Plan de despliegue

> La aplicación **todavía no está lista para producción**. Este documento describe lo que falta y cómo hacerlo. No se ha desplegado en ningún entorno.

## 1. Bloqueantes antes del primer despliegue

| # | Tarea | Motivo |
|---|---|---|
| 1 | Revisión de seguridad final (etapa 6) y prueba de recorrido completo | Requisito del plan. |
| 2 | Revisar en producción las cabeceras de seguridad ya definidas (CSP, HSTS…) y configurar el proxy de confianza para `x-forwarded-for` | Hay cabeceras en `next.config.ts`; la CSP permite scripts en línea. El límite por IP depende del proxy. |
| 3 | Limitación de solicitudes en las Server Actions autenticadas sensibles | La autenticación, la página pública y el formulario de captación ya tienen límites. |
| 4 | Verificación de email y recuperación de contraseña | Hoy no hay email transaccional. |
| 5 | Copias de seguridad automáticas con restauración probada | No hay ninguna configurada. |
| 6 | Revisar las vulnerabilidades de `npm audit` | A 2026-10-18 no hay ninguna en dependencias de producción; hay 5 altas en herramientas de desarrollo (cadena de `eslint-config-next`: `braces`/`micromatch`), que no se despliegan. |

## 2. Arquitectura de producción propuesta (bajo coste)

- **Un servidor (VPS)**:
  - Node.js 24, `npm run build` y `npm start` detrás de un proxy inverso con TLS (Caddy o Nginx con Let's Encrypt).
  - `npm run worker` como servicio aparte (systemd o pm2), con reinicio automático.
  - PostgreSQL 17 o superior en el mismo servidor o gestionado, **sin exposición a internet**.
- Alternativa: una plataforma de Node.js con un proceso web y otro de trabajo, más PostgreSQL gestionado. El worker necesita un proceso de larga duración, así que las funciones *serverless* no sirven para él.

Los precios de cada opción deben comprobarse en el momento de contratar; no se incluyen aquí (ver [COST_MODEL.md](COST_MODEL.md)).

## 3. Variables de entorno de producción

- `DATABASE_URL`: usuario con permisos solo sobre su base de datos.
- `BETTER_AUTH_SECRET`: aleatorio, de 32 o más caracteres, distinto del de desarrollo.
- `BETTER_AUTH_URL`: la URL https pública.
- Las claves de IA, solo si se usan. Guárdalas en el gestor de secretos de la plataforma, nunca en el repositorio.
- No definas `DATABASE_URL_TEST` en producción.

## 4. Procedimiento

1. `npm ci && npm run build`.
2. `npx prisma migrate deploy`. Antes, haz una copia de seguridad; las migraciones se revisan antes de aplicarse.
3. Arranca la web y el worker. Comprueba `/login` y Administración → Integraciones.
4. Registra las tarifas de IA vigentes (Administración → Tarifas de IA), con fecha y fuente.

## 5. Copias de seguridad

- `pg_dump` diario cifrado y copiado fuera del servidor; conservar 7 diarias, 4 semanales y 3 mensuales.
- Una prueba de restauración al mes en una base de datos temporal.

## 6. Después del lanzamiento

- Políticas RLS de PostgreSQL como segunda barrera de aislamiento.
- Monitorización de errores y de la cola. La página Tareas ya avisa si hay trabajos pendientes desde hace más de 5 minutos.
- Integraciones reales según [INTEGRATIONS.md](INTEGRATIONS.md).
