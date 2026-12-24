# Requerimiento: anuncio con 3 hooks y secuencia de 5 mensajes

## Contexto

Es la fase 3 de la integración del método de la skill `.claude/skills/embudo-de-ventas`, el embudo PAS, en la app. Ya están hechas:

- **Fase 2:** página de venta PAS (`docs/specs/2026-11-09-pagina-venta-pas`).
- **Fase 1:** modo dueño único (`docs/specs/2026-11-08-modo-dueno-unico`).

El flujo «Crear embudo con IA» (`src/server/modules/sales-page-flow`) termina con el paso «Campaña» (`campaign-assistant`). El método de referencia está en `SKILL.md`, etapas 1 y 6, y en `references/variantes-producto.md` y `references/prompts-imagen.md`.

## Alcance

1. **Anuncio gancho (etapa 1).** Amplía el paso «Campaña» o el agente `campaign-assistant` para que genere, como **borrador**:
   - 3 variaciones de hook con ángulos distintos: dolor, curiosidad o mecanismo, y resultado o identidad;
   - el texto principal del anuncio, el titular y el CTA;
   - el formato recomendado: imagen, carrusel o video corto;
   - para video, el guion de los primeros 3 segundos;
   - un prompt de imagen en inglés por variación, sin texto en la imagen y con la proporción del anuncio (4:5 para el feed y 9:16 para historias).

   Se guardan asociados a la campaña o al embudo, según la arquitectura. Se muestran en la pantalla de la campaña con «Copiar texto» y «Copiar prompt».
2. **Secuencia de seguimiento (etapa 6).** Un agente nuevo, o una extensión del existente, redacta una secuencia de 5 mensajes que cubre entrega, activación, recompra y referidos.
   - Cada mensaje lleva su canal (email o WhatsApp, según el tipo de producto y el mercado), su momento de envío («inmediato», «día 2», «día 7»…), el asunto si es email y el texto completo.
   - En un producto **digital**, el foco es la activación: la primera victoria rápida.
   - En un producto **físico**, el foco es la confianza durante la espera y el uso correcto: confirmación del pedido, guía de envío, entrega con instrucciones de uso, petición de reseña o foto real, y recompra o referido.
   - Si el producto es de pago contra entrega, incluye la confirmación del pedido por WhatsApp.

   Se guarda como **borrador** asociado al producto o al embudo y se muestra en una pantalla con «Copiar».
3. **Envío.** Esta fase **no envía nada**: no hay integración real de envío. Si algún día se envía, solo será a contactos con consentimiento registrado y pasará por el interruptor «enviar» del modo dueño único. Déjalo documentado.
4. **Honestidad**, con las mismas reglas que el copywriter:
   - sin testimonios, cifras ni urgencia inventados;
   - sin promesas de salud ni de ingresos;
   - los datos que falten (plazos de envío, enlace de acceso) quedan como marcadores entre corchetes o como valores estimados declarados.
5. **Flujo.** Los pasos nuevos se integran en «Crear embudo con IA» sin pasarse del presupuesto de tiempo del flujo (existe una prueba de presupuesto que no se relaja). Si hace falta, la secuencia se genera como un paso o una tarea aparte.
6. **Pruebas:**
   - `mock` y `check` de los agentes: 3 hooks distintos, 5 mensajes y prompts sin texto;
   - nada inventado;
   - aislamiento multi-tenant;
   - integración en el flujo;
   - la prueba de presupuesto de tiempo.

## Fuera de alcance

- Enviar mensajes reales.
- Publicar anuncios en Meta o TikTok.
- Gastar presupuesto.
- Order bump, upsell y downsell (fase 4).

## Restricciones

Migración solo aditiva. No se lee `.env`. Textos en español.
