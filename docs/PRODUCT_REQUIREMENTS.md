# Requisitos del producto — AI Revenue OS

## 1. Visión

Plataforma para que un emprendedor investigue mercados, defina productos y ofertas, genere material comercial, gestione prospectos y mida la rentabilidad con ayuda de agentes de IA controlados. A largo plazo: SaaS multiempresa por suscripción.

La aplicación **no garantiza ingresos**. Su valor es acelerar la validación comercial mediante experimentos medibles.

## 2. Usuario principal

- Emprendedor individual o equipo pequeño (1–5 personas) en Colombia/Latinoamérica.
- Experiencia técnica limitada; necesita interfaz en español y moneda COP.
- Presupuesto bajo: el uso de IA debe ser controlable y visible.

## 3. Principios

1. **Veracidad**: distinguir hechos, inferencias, hipótesis, estimaciones y datos simulados.
2. **Control humano**: las acciones de riesgo requieren aprobación.
3. **Coste controlado**: límites por ejecución, por organización y por mes.
4. **Funcionalidad completa** antes que cantidad de pantallas.
5. **Proveedores sustituibles** (IA, email, pagos, mensajería).

## 4. Recorrido del MVP (criterio de aceptación principal)

1. Crear un usuario.
2. Iniciar sesión.
3. Crear un producto.
4. Registrar su costo y precio.
5. Crear una investigación comercial.
6. Generar una oferta asistida por IA.
7. Revisar y aprobar la oferta.
8. Crear una página o material de ventas.
9. Registrar un prospecto.
10. Ejecutar una conversación de prueba.
11. Registrar un pedido de prueba claramente identificado.
12. Registrar los costos asociados.
13. Consultar los resultados en el dashboard.
14. Revisar el historial de acciones del agente.
15. Verificar los límites de consumo y permisos.

## 5. Prioridad de módulos

| Prioridad | Módulo | Alcance MVP |
|---|---|---|
| P0 | L. Administración (usuarios, organización, roles) | Registro, login, organización por usuario, roles, ajustes, auditoría. |
| P0 | C. Productos | CRUD, categorías, costo, precio, moneda, tipo (digital/físico/servicio), estado, beneficios, público. |
| P0 | B. Investigación | Investigaciones con hallazgos clasificados (hecho/inferencia/hipótesis), fuentes con fecha, confianza, experimentos de validación. |
| P0 | D. Ofertas | Ofertas versionadas vinculadas a producto, flujo de estados y aprobación. |
| P0 | E. Agentes | Registro de agentes, instrucciones versionadas, ejecución con límites, historial y consumo. |
| P0 | G. Páginas de venta | Plantilla de secciones configurables, generación con IA, vista previa, publicación con aprobación. |
| P0 | H. CRM | Contactos, empresas, prospectos, etapas, notas, interacciones, consentimiento, tareas de seguimiento, vista de embudo. |
| P0 | I. Conversaciones | Simulador de chat con asistente de ventas basado en información verificada del producto/oferta. |
| P0 | K. Analítica | Pedidos, pagos, devoluciones, gastos, cálculo de margen y beneficio, filtros. |
| P0 | A. Dashboard | Resumen con separación real/prueba/estimación. |
| P1 | J. Automatizaciones | Cola de tareas en segundo plano, reintentos, idempotencia, tareas programadas, historial. |
| P1 | F. Campañas | Campañas con objetivo, público, presupuesto, variantes de contenido y enlaces UTM. Sin publicación externa. |
| P2 | Integraciones reales | Email, WhatsApp, pagos (Wompi/Mercado Pago/Stripe), anuncios. Solo interfaces en el MVP. |
| P2 | SaaS | Facturación de suscripciones, invitaciones, multi-organización por usuario. |

## 6. Requisitos funcionales clave

### Veracidad y datos
- RF-1: Toda entidad comercial (pedido, pago, devolución, gasto, contacto, prospecto, interacción) tiene `dataOrigin`: REAL, TEST o DEMO.
- RF-2: El dashboard muestra por defecto solo datos REAL y permite incluir TEST/DEMO con una marca visible.
- RF-3: Las salidas generadas por el proveedor simulado se marcan como "Simulado" en la interfaz y en la base de datos.
- RF-4: Los agentes no pueden registrar testimonios, garantías, descuentos o certificaciones como hechos; las garantías solo existen si un humano las registra y aprueba.

### Control y límites
- RF-5: Cada ejecución de agente verifica permisos, presupuesto por ejecución, presupuesto mensual de la organización, límite de tokens, tiempo máximo y número máximo de pasos.
- RF-6: Las acciones se clasifican por nivel de riesgo (1, 2, 3). Nivel 3 siempre requiere aprobación explícita de un OWNER/ADMIN.
- RF-7: Toda operación sensible queda en el registro de auditoría.

### Multiempresa
- RF-8: Todos los datos de negocio pertenecen a una organización; un usuario solo accede a organizaciones donde es miembro.

## 7. Requisitos no funcionales

- Interfaz en español, adaptable a móvil, accesibilidad básica (etiquetas, foco, contraste).
- Moneda configurable por organización (por defecto COP).
- Pruebas automatizadas de cálculos, permisos, aislamiento, agentes y cola de tareas.
- Funcionamiento sin proveedores externos (modo simulado).
- Coste de infraestructura local: 0.

## 8. Fuera del alcance del MVP

- Publicación automática de anuncios o gasto publicitario.
- Cobros reales en línea.
- Envío real de WhatsApp/email (solo interfaces y adaptador de consola/simulado).
- Editor visual de páginas tipo "arrastrar y soltar".
- Inventario multi-bodega.
- Facturación SaaS.
