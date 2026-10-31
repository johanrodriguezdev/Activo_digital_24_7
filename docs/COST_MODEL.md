# Modelo de costes

## 1. Costes de desarrollo local

| Elemento | Coste |
|---|---|
| Node.js, PostgreSQL, Next.js, Prisma, Better Auth, Vitest | 0 (código abierto) |
| Proveedor de IA simulado | 0 |
| Ollama con un modelo local (opcional) | 0 en dinero; consume CPU/RAM/GPU del equipo |
| Proveedor de IA en la nube (opcional) | Variable según tokens; ver sección 3 |

## 2. Costes estimados de producción futura (a verificar antes de contratar)

No se incluyen precios concretos porque cambian con frecuencia y deben comprobarse en la web de cada proveedor en el momento de contratar. Categorías a presupuestar:

- Servidor (VPS) o plataforma de despliegue.
- PostgreSQL gestionado o en el propio servidor, con copias de seguridad.
- Dominio y certificado TLS (Let's Encrypt es gratuito).
- Email transaccional.
- Proveedor de IA.
- Pasarela de pagos (comisión por transacción).

## 3. Control del coste de IA en la aplicación

La aplicación **no trae tarifas preconfiguradas** para proveedores reales: no se inventan precios.

- Las tarifas se registran en **Administración → Tarifas de IA** (tabla `ModelPricing`):
  - precio en USD por millón de tokens de entrada y de salida;
  - **fecha de verificación**, que no puede ser futura;
  - URL https de la fuente.

  Pasados 90 días, la tarifa se marca para revisión.
- Cada intento de llamada registra los tokens que informa el proveedor (`AiUsage`).
- El coste se calcula en `src/server/ai/cost.ts` como `tokens_entrada × tarifa_entrada / 1.000.000 + tokens_salida × tarifa_salida / 1.000.000`.
  - Si el proveedor no informa tokens, se estiman (unos 4 caracteres por token) y el registro queda marcado como **estimado**.
  - Si el modelo en uso es de pago y no tiene tarifa, **el agente no se ejecuta**.
  - Si la respuesta la generó otro modelo (fallback de Anthropic) sin tarifa registrada, el coste queda como **desconocido**: se cuenta aparte y no se suma al gasto.
- El proveedor simulado y Ollama tienen coste 0. Las salidas del simulado se marcan como simuladas.
- El coste de IA se informa aparte, en USD, y no se mezcla con los gastos del negocio.

### Límites (configurables en Administración → General)

| Límite | Valor inicial | Efecto al superarlo |
|---|---|---|
| Coste máximo por ejecución de agente | 0,05 USD | La ejecución no se inicia o se detiene; estado `BUDGET_EXCEEDED`. |
| Tokens máximos por ejecución | definido por agente (p. ej. 4.000 de salida) | Se envía como `max_tokens` al proveedor. |
| Presupuesto mensual de IA por organización | 5 USD | Se bloquean nuevas ejecuciones hasta el mes siguiente o hasta subir el límite. |
| Ejecuciones por usuario por hora | 30 | Rechazo con mensaje claro. |
| Alerta de consumo | 80 % del presupuesto mensual | Aviso en el dashboard. |

## 4. Costes comerciales que la app calcula

Son funciones puras en `src/server/modules/finance/calculations.ts`, probadas en `tests/finance.test.ts`. Se calculan **por moneda**: nunca se suman importes en monedas distintas. Los pedidos cancelados no cuentan.

- Ingresos brutos = Σ (precio unitario × cantidad).
- Ingresos netos = ingresos brutos − descuentos − devoluciones.
- Costes variables = coste de producto + envío + comisión de pago + comisiones + otros costes del pedido.
  - El coste unitario se copia del producto o variante al crear el pedido. Si después cambia el coste del producto, los pedidos anteriores no varían.
  - El envío se registra en el pedido, no por línea.
- Margen de contribución = ingresos netos − costes variables.
- Beneficio = margen de contribución − gastos **reales** del periodo. Los gastos marcados como estimación se muestran aparte, junto al beneficio que resultaría si se incluyeran.
- Los pagos confirmados se muestran por separado de lo facturado.
- Solo se suman los datos `REAL`. Los `TEST` y `DEMO` se muestran separados.
- CAC = gasto real en publicidad / clientes nuevos (con su primer pedido no cancelado en el periodo). **Solo se muestra si hay gasto y clientes nuevos**; si no, se indica qué falta.
- ROAS = ingresos netos / gasto en publicidad. Solo se muestra si hay gasto.
