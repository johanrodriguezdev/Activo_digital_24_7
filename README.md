# AI Revenue OS

Plataforma web para pequeños negocios que reúne en un solo lugar la investigación de mercado, los productos y las ofertas, las páginas de venta, las campañas, el CRM, las conversaciones de venta asistidas por IA, las tareas automáticas y el análisis de rentabilidad.

> **Estado:** versión de desarrollo local (0.1.0). **No está lista para producción**: falta el plan de despliegue ejecutado, las integraciones reales (email, WhatsApp, pagos) y la revisión de seguridad final. Ver [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Qué hace hoy

| Área | Qué puedes hacer |
|---|---|
| Panel | Ventas, margen, gastos, embudo y consumo de IA, separando datos reales, de prueba y de demostración. |
| Investigación | Investigaciones con fuentes, hallazgos clasificados (hecho / inferencia / hipótesis), competidores y experimentos. |
| Productos y ofertas | Catálogo con costes; ofertas versionadas con aprobación antes de publicarse. |
| Páginas de venta | Editor por secciones, vista previa y publicación con aprobación en `/p/<organización>/<página>`. |
| Campañas | Campañas con variantes de contenido, enlaces con UTM y resultados. **No gasta en publicidad**: el presupuesto es informativo. |
| CRM | Contactos con consentimientos, prospectos por etapas, interacciones y seguimientos. |
| Conversaciones | Simulador de conversaciones con el asistente de ventas (no envía mensajes reales). |
| Agentes de IA | 8 agentes especializados y un coordinador, con instrucciones versionadas, límites de coste y registro de cada ejecución. |
| Tareas automáticas | Cola en segundo plano con reintentos, prioridades, cancelación y programaciones. |
| Finanzas | Pedidos, pagos, devoluciones, gastos y rentabilidad (CAC solo cuando hay datos para calcularlo). |
| Administración | Configuración, miembros y roles, tarifas de IA, estado de integraciones y registro de auditoría. |

Sin clave de IA la aplicación funciona con un **proveedor simulado**, y todas sus respuestas aparecen marcadas como simuladas.

## Puesta en marcha rápida

Requisitos: Node.js 24 y los binarios de PostgreSQL (17 o superior). Docker no hace falta.

```bash
npm install
npm run setup     # crea .env con secretos aleatorios, inicia PostgreSQL en el puerto 5433 y aplica migraciones
npm run dev       # http://localhost:3000 → crea tu cuenta en /registro
npm run worker    # en otra terminal: procesa las tareas en segundo plano
```

Guía detallada: [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

## Comandos

| Comando | Para qué |
|---|---|
| `npm run dev` | Servidor de desarrollo. |
| `npm run worker` | Proceso de tareas en segundo plano (`-- --once` procesa lo pendiente y termina). |
| `npm run check` | Comprobación de tipos, lint y pruebas. |
| `npm run build` | Compilación de producción. |
| `npm run db:start` / `db:stop` / `db:status` | Controla el PostgreSQL local del proyecto. |
| `npm run db:migrate` | Aplica las migraciones pendientes. |
| `SEED_DEMO_ORG=<slug> npm run db:seed` | Carga datos de demostración (marcados como DEMO) en tu organización. |

## Documentación

- [Auditoría inicial](docs/PROJECT_AUDIT.md) · [Requisitos](docs/PRODUCT_REQUIREMENTS.md) · [Arquitectura y ADR](docs/ARCHITECTURE.md)
- [Modelo de datos](docs/DATA_MODEL.md) · [Seguridad](docs/SECURITY_MODEL.md) · [Costes](docs/COST_MODEL.md)
- [Instalación local](docs/LOCAL_SETUP.md) · [Pruebas](docs/TESTING.md) · [Proveedores de IA](docs/AI_PROVIDERS.md)
- [Integraciones](docs/INTEGRATIONS.md) · [Plan de despliegue](docs/DEPLOYMENT_PLAN.md) · [Plan de implementación](docs/IMPLEMENTATION_PLAN.md) · [Cambios](docs/CHANGELOG.md)

Para asistentes de código: [AGENTS.md](AGENTS.md).
