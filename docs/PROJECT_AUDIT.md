# Auditoría inicial del proyecto

Fecha: 2026-10-18

## 1. Estado del directorio de trabajo

- Ruta: `C:\Users\johan\Documentos\Apps\Activo_digital_24_7`
- Estado encontrado: **directorio vacío**. No había código, repositorio Git, documentación, base de datos, variables de entorno ni integraciones previas.
- Conclusión: se crea una aplicación nueva. No hay código existente que migrar, eliminar o proteger dentro de esta carpeta.

## 2. Entorno de la máquina

| Elemento | Estado | Observaciones |
|---|---|---|
| Sistema operativo | Windows 11 Home 10.0.26300 | Rutas con espacios y tildes en el usuario (`Johan Rodriguez Peña`); los scripts deben citar rutas. |
| Node.js | 24.14.0 | Compatible con Next.js 16 y Prisma 7. |
| npm | 11.9.0 | Gestor elegido (pnpm no está instalado; no se añade para no aumentar requisitos). |
| Git | 2.53 | Disponible. El proyecto se inicializó como repositorio Git (rama `master`), todavía **sin commits**. |
| Docker | No instalado | No se usa Docker para el desarrollo local. |
| PostgreSQL 17 | Servicio `postgresql-x64-17` en ejecución, puerto 5432 | Pertenece a otros proyectos. **No se modifica** ni se leen sus credenciales. |
| PostgreSQL 18 | Solo herramientas de cliente en `C:\Program Files\PostgreSQL\18` | No incluye la carpeta `share` necesaria para crear un clúster. *(Corregido el 2026-10-18; la primera versión de esta auditoría decía que se usarían estos binarios.)* |
| Binarios de servidor de PostgreSQL 17 | `C:\Program Files\PostgreSQL\17\bin` | Se usan **solo los ejecutables** para crear un clúster **propio del proyecto** en el puerto 5433, con datos en `.local/pgdata` (ignorado por Git). El servicio del puerto 5432 y sus datos no se tocan. |
| winget | 1.29 | Disponible si en el futuro hiciera falta instalar herramientas. |
| Acceso a internet / npm | Disponible | Registro npm accesible. |

## 3. Proyectos relacionados en la carpeta superior

En `C:\Users\johan\Documentos\Apps` existen otros proyectos del mismo propietario (`Dropmanager`, `SellFlow`, `ProductosDigitales`, `Agent IA`, `ai-memory-os`, `Project_Manager`, etc.). Son repositorios independientes. Esta aplicación **no depende de ellos ni los altera**. `Dropmanager` usa Next.js 16 + Prisma 7, lo que confirma que ese stack funciona en esta máquina.

No se revisaron archivos `.env` ni secretos de esos proyectos.

## 4. Riesgos identificados

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Alcance muy amplio (12 módulos) para 12 semanas y una persona | Alto | Priorizar el recorrido del MVP (sección 15 del encargo) y dejar módulos secundarios con modelo de datos e interfaces preparadas. |
| Coste de la IA sin control | Alto | Presupuestos por ejecución y por organización, registro de consumo y proveedor simulado por defecto. |
| Dependencia de un proveedor de IA | Medio | Interfaz común `AiProvider`; proveedores OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Ollama) y Anthropic intercambiables. |
| Fugas de datos entre organizaciones (SaaS futuro) | Alto | Todo servicio recibe un contexto de organización y filtra por `organizationId`; pruebas de aislamiento. |
| Presentar datos simulados como reales | Alto | Campo `dataOrigin` (REAL / TEST / DEMO) en entidades comerciales; marcas visibles en la interfaz; salidas de IA simulada marcadas. |
| Conflicto con el PostgreSQL existente | Medio | Clúster propio en otro puerto y carpeta; el usuario puede apuntar `DATABASE_URL` a otro servidor si lo prefiere. |
| Versiones muy recientes con cambios incompatibles (Next 16, Prisma 7) | Medio | Fijar versiones exactas, consultar la documentación incluida en `node_modules`, ejecutar build y pruebas. |
| Propietario con experiencia técnica limitada | Medio | Documentación paso a paso, scripts `npm run` con nombres claros, mensajes de error en español. |
| Cumplimiento legal (Ley 1581 de 2012 en Colombia, GDPR si aplica) | Medio | Registro de consentimientos y origen del dato; sin scraping masivo ni envíos no solicitados. |

## 5. Dependencias externas

Obligatorias para desarrollo local: Node.js, npm, PostgreSQL (binarios locales).

Opcionales (la app funciona sin ellas en modo simulado):
- Clave de API de un proveedor de IA (OpenAI, Anthropic, DeepSeek, OpenRouter) u Ollama local.
- Proveedor de email, WhatsApp, pagos y plataformas de anuncios (fases posteriores).

## 6. Decisiones derivadas de la auditoría

1. Proyecto nuevo con monolito modular en Next.js (ver `ARCHITECTURE.md`).
2. Base de datos local propia, creada con los binarios de servidor de PostgreSQL 17 (ver ADR-003 en `ARCHITECTURE.md`).
3. Proveedor de IA simulado por defecto hasta que el propietario configure credenciales.
4. Cola de tareas sobre PostgreSQL, sin Redis (ver ADR-005).
