# Proveedores de IA

## 0. Rutas por tipo de tarea (router)

En **Administración → Modelos de IA** una persona asigna, para cada tipo de tarea, un modelo principal y hasta dos respaldos (`ModelRoute`). Código: `src/server/ai/router.ts`. Cada agente pertenece a una clase (`agents/task-class.ts`):

| Clase | Agentes |
|---|---|
| `BULK_TEXT` | investigador, diseñador de página, clasificador de compradores, buscador de productos |
| `REASONING` | oportunidades, estratega, ofertas complementarias, embudo, revisor de afirmaciones, resultados |
| `COPY` | copywriter, campañas, asistente de ventas, seguimiento y secuencias |

- Una clase **sin rutas** usa el proveedor global de `.env` (sección 1).
- Cada ruta de pago necesita su clave y su tarifa; si le falta alguna, se salta. Si ninguna sirve, la ejecución falla con el motivo: **nunca se sustituye por datos simulados**.
- **Respaldo**: ante límite de uso, tiempo agotado, caída, credenciales, solicitud inválida o salida no válida o truncada. **No** ante un rechazo de contenido (`REFUSAL`).
- Los intentos del agente se reparten entre las rutas, así que su tiempo máximo no crece. `AiUsage` guarda `taskClass` y `fallbackFrom`.
- **Corrección**: si una salida real incumple las reglas de negocio, el modelo recibe los motivos y la rehace una vez, dentro de los mismos límites de intentos y gasto. La nueva salida pasa por la misma validación.
- DeepSeek se llama con el razonamiento desactivado (`thinking: disabled`), porque gastaría los tokens de la respuesta. Su precio cambia por franja horaria: registra la tarifa de hora punta para no subestimar el gasto.

## 1. Cómo se elige el proveedor

Se elige con dos variables de `.env`, que el servidor lee al arrancar:

```
AI_DEFAULT_PROVIDER=mock | anthropic | openai | deepseek | openrouter | ollama
AI_DEFAULT_MODEL=<identificador exacto del modelo>
```

Si falta algo, la aplicación **vuelve al proveedor simulado** y explica el motivo en Agentes y en Administración → Integraciones. Lo que puede faltar:

- la clave del proveedor;
- el modelo, en todos los proveedores salvo Anthropic;
- la URL de Ollama.

Nunca se muestra el valor de una clave, solo si está definida.

| Proveedor | Variables | Modelo por defecto | Coste |
|---|---|---|---|
| `mock` (simulado) | ninguna | `mock` | 0. Salidas marcadas como simuladas. |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-opus-5-5` si no se indica otro | Según la tarifa registrada. |
| `openai` | `OPENAI_API_KEY` | ninguno: hay que indicarlo | Según la tarifa registrada. |
| `deepseek` | `DEEPSEEK_API_KEY` | ninguno | Según la tarifa registrada. |
| `openrouter` | `OPENROUTER_API_KEY` | ninguno | Según la tarifa registrada. |
| `ollama` (local) | `OLLAMA_BASE_URL` (p. ej. `http://localhost:11434`; se admite con o sin `/v1`) | ninguno | 0 en dinero; usa los recursos del equipo. |

Tras cambiar `.env`, reinicia `npm run dev` y `npm run worker`.

## 2. Tarifas: nunca inventadas

La aplicación no incluye precios. Para un proveedor de pago, registra en **Administración → Tarifas de IA**:

- el precio en USD por millón de tokens de entrada y de salida;
- la fecha en que lo comprobaste (no puede ser futura);
- la URL https de la página oficial de precios (recomendada).

Pasados 90 días, la tarifa se marca para revisión.

- **Sin tarifa** para el modelo en uso, los agentes con proveedor de pago **no se ejecutan**.
- Si una llamada termina con un modelo que no tiene tarifa, su coste queda como **desconocido**: se cuenta aparte y no se suma al gasto.

## 3. Cómo se calcula y se atribuye el coste

- Cada intento de llamada registra un `AiUsage` con proveedor, modelo, tokens, latencia y coste. El coste se calcula con `computeCost`, en `src/server/ai/cost.ts`.
- Si el proveedor no informa los tokens, se estiman y el registro queda marcado como estimado.
- **Fallback de servidor de Anthropic (activado).** El adaptador envía `fallbacks: "default"`, con la beta `server-side-fallback-2026-07-01`. Si el modelo pedido declina la solicitud por política, el propio servidor de Anthropic reintenta con su modelo sustituto. La aplicación registra el modelo que generó la respuesta (el último bloque `fallback`) y calcula el coste con **la tarifa de ese modelo**. Si no hay tarifa registrada para él, el coste queda como desconocido.
- Los reintentos los gestiona el ejecutor de agentes, no el SDK (`maxRetries: 0`), para que cada intento quede contabilizado.
- Presupuestos configurables en Administración → General:
  - coste máximo por ejecución;
  - presupuesto mensual por organización;
  - ejecuciones por persona y hora;
  - umbral de alerta.

## 4. Detalles por adaptador

- **Anthropic**:
  - SDK oficial `@anthropic-ai/sdk`.
  - Salida estructurada validada con Zod (`betaZodOutputFormat`) y pensamiento adaptativo.
  - Errores traducidos a códigos propios: TIMEOUT, RATE_LIMIT, AUTH, REFUSAL, TRUNCATED, INVALID_OUTPUT.
- **Compatibles con OpenAI** (OpenAI, DeepSeek, OpenRouter, Ollama):
  - Un adaptador común por `fetch`.
  - Salida en JSON, validada con el mismo esquema Zod.
- **Simulado**: respuestas deterministas que cumplen el esquema. Las secciones de páginas de venta y las variantes de campaña con texto simulado no pueden publicarse ni aprobarse hasta que una persona las edite.

## 5. Seguridad

- Las claves se leen solo en el servidor. Nunca se guardan en la base de datos, ni se envían al navegador ni a los modelos.
- El contenido externo (fuentes web, mensajes de prospectos) se pasa delimitado y marcado como datos no confiables.
- Las salidas se validan contra un esquema. Además pasan reglas de negocio: se rechazan los testimonios, descuentos, garantías o resultados inventados.
