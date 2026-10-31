# Integraciones

## 1. Estado actual

| Tipo | Contrato (`src/server/integrations/types.ts`) | Estado |
|---|---|---|
| IA | `AiProvider` (`src/server/ai/types.ts`) | **Implementado**: Anthropic, compatibles con OpenAI, Ollama y simulado. Ver [AI_PROVIDERS.md](AI_PROVIDERS.md). |
| Email | `EmailSender` | Solo contrato. No se envían emails. |
| WhatsApp y mensajería | `MessagingChannel` | Solo contrato. Las conversaciones son simuladas. |
| Pagos | `PaymentGateway` | Solo contrato. Los pedidos y pagos se registran a mano. |
| Tienda online | `EcommerceConnector` | Solo contrato (de solo lectura). |
| Analítica | `AnalyticsSink` | Solo contrato. |
| Archivos | `FileStorage` | **Implementado en local** (`src/server/integrations/storage/local.ts`): las imágenes de producto se guardan en disco bajo `FILE_STORAGE_DIR` (por defecto `.local/uploads`, excluida de Git). En la nube, pendiente. En producción, esa carpeta necesita un volumen persistente y copia de seguridad. |
| Publicidad | — | Sin contrato. **Nunca se gastará en publicidad automáticamente**; una futura integración solo leerá resultados. |

El estado se consulta en **Administración → Integraciones**, solo con rol de propietario o administrador. Para cada variable de IA se indica si está definida, nunca su valor.

## 2. Reglas para implementar un adaptador

1. Implementa la interfaz en `src/server/integrations/<tipo>/<proveedor>.ts` con `import "server-only"`.
2. Lee los secretos de variables de entorno. Añade la variable **sin valor** a `.env.example`. `Integration.settings` solo guarda configuración no secreta.
3. Valida con Zod toda respuesta y todo webhook del tercero; son datos no confiables. Los webhooks deben verificar la firma antes de procesar nada.
4. Para acciones con efecto externo:
   - Enviar un mensaje requiere un consentimiento registrado para esa finalidad (`consentRecordedAt`). Cobrar o reembolsar es riesgo 3 y necesita aprobación humana.
   - Toda acción queda en la auditoría.
5. Ejecuta los envíos masivos o lentos como tareas de la cola (`jobs/registry.ts`), con clave de idempotencia para no enviar dos veces.
6. Añade pruebas con un adaptador falso; las pruebas nunca llaman al servicio real.
7. Prohibido: extracción masiva de datos personales, spam y mecanismos para evadir los límites de las plataformas.

## 3. Prioridad sugerida

1. **Email** (seguimientos aprobados, con consentimiento).
2. **Pagos** (enlace de pago y webhook de confirmación que crea el `Payment`).
3. **WhatsApp** (API oficial de WhatsApp Business; plantillas aprobadas por Meta).
4. **Tienda online** (importación de catálogo).
