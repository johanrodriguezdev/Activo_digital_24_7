# Plan de implementación

Las etapas son objetivos de planificación, no garantías. Si hay retrasos, se prioriza el recorrido del MVP.

Leyenda: ✅ hecho y verificado (con pruebas automáticas o comprobado en el servidor de desarrollo) · 🟡 parcial · ⬜ pendiente

## Etapa 1 (semanas 1–2): fundamentos
- ✅ Auditoría, requisitos, arquitectura, costes y seguridad
- ✅ Proyecto Next.js 16 con TypeScript, Tailwind y ESLint
- ✅ PostgreSQL local (scripts de inicio y parada) y Prisma con migraciones
- ✅ Autenticación (registro, inicio y cierre de sesión) y una organización por usuario
- ✅ Roles, permisos y contexto de organización
- ✅ Navegación lateral y estructura de páginas
- ✅ Registro de auditoría
- ✅ Primeras pruebas (permisos y aislamiento)

## Etapa 2 (semanas 3–4): productos y ofertas
- ✅ Productos y categorías, con costes, precios, variantes y proveedores
- ✅ Investigaciones con hallazgos (hecho, inferencia o hipótesis), fuentes, competidores y experimentos
- ✅ Ofertas versionadas, con flujo de estados
- ✅ Aprobaciones

## Etapa 3 (semanas 5–6): agentes y contenido
- ✅ Interfaz común de modelos y proveedor simulado
- ✅ Proveedores compatibles con OpenAI y Anthropic (SDK oficial). Probados con adaptadores falsos, **no contra las API reales**: no hay claves configuradas.
- ✅ Nueve agentes (ocho de modelo y el coordinador). El analista de resultados está conectado a Analítica («Interpretación con IA» en /analitica).
- ✅ Historial de ejecuciones, consumo, tarifas y límites
- ✅ Páginas de venta con plantilla, vista previa y publicación

## Etapa 4 (semanas 7–8): ventas y CRM
- ✅ Contactos, empresas, prospectos, embudo y consentimientos
- ✅ Interacciones y tareas de seguimiento
- ✅ Simulador de conversaciones con el asistente de ventas
- ✅ Tareas programadas

## Etapa 5 (semanas 9–10): medición y automatización
- ✅ Pedidos, pagos, devoluciones y gastos
- ✅ Cálculos de rentabilidad y panel (datos reales, de prueba y estimados por separado)
- ✅ Worker con reintentos, idempotencia y recuperación
- ✅ Campañas y variantes, sin gasto automático
- ✅ Administración: configuración, miembros, tarifas de IA, integraciones y auditoría

## Etapa 6 (semanas 11–12): estabilización
- ⬜ Pruebas de recorrido completo en el navegador (hoy: pruebas de integración y comprobaciones HTTP manuales)
- ⬜ Revisión de seguridad final (ver la sección 9 de SECURITY_MODEL)
- ✅ Documentación: README, AGENTS, los documentos de `docs/` y los ADR
- ⬜ Copias de seguridad y despliegue (ver DEPLOYMENT_PLAN)
- ⬜ Adaptadores de integración reales (ver INTEGRATIONS)

## Registro de avance

| Fecha | Bloque | Verificación |
|---|---|---|
| 2026-10-18 | Etapas 1–5 y Administración | typecheck sin errores · ESLint sin errores · 111/111 pruebas en 14 archivos · `next build` correcto · comprobaciones HTTP de las páginas de Administración (200) |
| 2026-10-18 | Embudos, plantillas de página, formulario de captación, diseño y métricas por paso | typecheck sin errores · ESLint sin errores · 136/136 pruebas en 17 archivos · `next build` correcto · `/p/` inexistente responde 404 |
| 2026-10-18 | Copywriter v2 (listas y botones), redacción de embudo completo en segundo plano, CSP y HSTS | typecheck sin errores · ESLint sin errores · 137/137 pruebas en 17 archivos · `next build` correcto · recorrido HTTP del embudo 11/11 |
| 2026-10-18 | Lanzamiento de productos (asistente, plantillas físico/servicio, enlace de pago, campaña y redacción opcionales, lista y publicación en bloque), copywriter v3 con contexto del embudo, copia de instrucciones del código y duplicado de embudos entre productos | typecheck sin errores · ESLint sin errores · 143/143 pruebas en 17 archivos · `next build` correcto · recorrido con sesión 15/15 |
| 2026-10-18 | Documentación (DATA_MODEL, INTEGRATIONS, DEPLOYMENT_PLAN, CHANGELOG; correcciones en ARCHITECTURE, SECURITY_MODEL, COST_MODEL y PROJECT_AUDIT) | Revisada contra el código; se corrigieron afirmaciones que no se cumplían (la retención de datos, el borrado de contactos a petición, las herramientas de los agentes y la versión de PostgreSQL). |
| 2026-10-19 | Recorrido completo por la interfaz con un producto de ejemplo (cuenta nueva → producto → oferta aprobada → embudo → redacción y diseño → publicación aprobada → visita y registro en modo prueba). Mejoras: primeros pasos en el Panel, botón de compra en la sección de precio (copywriter v4), aviso de costes, cabeceras y solicitante en Aprobaciones | typecheck sin errores · ESLint sin errores · 144/144 pruebas en 17 archivos · `next build` correcto · recorrido con sesión 15/15 · recorrido en navegador completo |
| 2026-10-19 | Rediseño de todos los formularios (secciones, barra de acciones fija, diálogo de confirmación propio, errores por campo con foco y valores conservados, filtros y plegables) | typecheck sin errores · ESLint sin errores · 144/144 pruebas en 17 archivos · `next build` correcto · capturas en escritorio y móvil, incluido un error de validación |
| 2026-10-20 | Menú lateral contraíble con usuario y selector de organización, Mi cuenta, Panel rediseñado y mejoras en listados y fichas (iconos, vuelta al listado, recuento y «Limpiar filtros») | typecheck sin errores · ESLint sin errores · 150/150 pruebas en 18 archivos · `next build` correcto · capturas en escritorio y móvil (menú contraído tras recargar, menús de usuario, cajón móvil, error de contraseña, listados filtrados) |
