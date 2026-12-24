# Requerimiento: order bump, upsell y downsell

## Contexto

Es la fase 4 y última de la integración del embudo PAS de la skill `.claude/skills/embudo-de-ventas` en la app. Corresponde a las etapas 4 (checkout + order bump) y 5 (upsell y downsell) de `SKILL.md`, con las diferencias por tipo de producto descritas en `references/variantes-producto.md`.

Fases anteriores, ya aprobadas:

- `docs/specs/2026-11-08-modo-dueno-unico`
- `docs/specs/2026-11-09-pagina-venta-pas`
- `docs/specs/2026-11-09-hooks-y-secuencia`

La app no procesa pagos: los botones de compra llevan al enlace de pago o de pedido externo que indica una persona (`checkoutUrl`).

## Alcance

1. **Ofertas complementarias** asociadas a la oferta principal, con migración solo aditiva.
   - Tres tipos: ORDER_BUMP, UPSELL y DOWNSELL.
   - Cada una lleva: nombre, qué incluye, por qué complementa la oferta principal, precio, moneda, enlace de pago o pedido (opcional, lo pone una persona) y estado (borrador, aprobada o archivada).
   - El dinero se guarda con `Decimal`.
   - Reglas de la skill:
     - el order bump cuesta entre el 10 % y el 30 % del precio principal y se usa *con* el producto;
     - el upsell es de mayor valor y es el «siguiente paso lógico»;
     - el downsell solo se ofrece si se rechaza el upsell, y es distinto: más barato y más simple, nunca el mismo producto rebajado.
2. **Agente que propone las ofertas complementarias** (nuevo, o extensión del estratega de ofertas). Usa los datos del producto y de la oferta aprobada, según el tipo de producto:
   - **Digital:** bump = plantillas, audio o minicurso; upsell = mentoría, comunidad o versión avanzada; downsell = versión básica o pago en cuotas.
   - **Físico:** bump = accesorio, repuesto, segunda unidad o envío prioritario; upsell = pack de 2 o 3 unidades o kit; downsell = unidad sin accesorios.

   El precio que propone va marcado como **«precio propuesto»** y declarado, como los valores estimados que ya existen. No se usa en ninguna página hasta que se aprueba la oferta complementaria. La aprobación pasa por el módulo de aprobaciones, así que el modo dueño único la resuelve según su interruptor de ofertas. Nada de descuentos, bonos, garantías ni urgencia inventados.
3. **Textos y páginas:**
   - **Order bump:** el texto de la casilla del checkout (titular corto y una línea de valor), para pegarlo en el checkout externo. También, opcionalmente, como sección de la página de venta junto al precio.
   - **Upsell y downsell:** una página corta cada una. Lleva titular, por qué ahora, qué incluye, precio, un botón «Sí, lo quiero» y un botón de rechazo neutro («No, gracias»), que nunca avergüenza. Debe integrarse con los embudos existentes (`SalesPageKind`, plantillas y orden de pasos: venta → upsell → downsell si se rechaza → gracias). Si hace falta añadir valores al enum, es un cambio aditivo.
   - Cada sección lleva `imageBrief` e `imagePrompt`, como en la fase 2.
4. **Integración en «Crear embudo con IA»:** genera las ofertas complementarias y sus páginas como borrador dentro del presupuesto de tiempo del flujo (la prueba no se relaja). Si no cabe, va como paso o tarea aparte.
5. **Pantalla:** en la ficha de la oferta o del producto, una sección «Ofertas complementarias» con las tres, su estado, el precio propuesto o el aprobado, el texto del order bump con «Copiar» y enlaces a las páginas de upsell y downsell.
6. **Corrección de defectos de la fase 3** (`docs/specs/2026-11-09-hooks-y-secuencia/05-qa.md`):
   - D-1: «día 1 · día 1» repetido en la secuencia.
   - D-2: «Revisar la secuencia» debe abrir la secuencia del flujo, no la última del producto.
   - D-3: el `check` de prompts debe detectar texto pedido también sin comillas (p. ej. «with the words», «text saying», «headline», «caption», «logo of»).
   - O-1: un nombre de producto con corchetes (p. ej. «[DEMO] …» del seed) no debe hacer fallar el paso «Redacción». Hay que distinguir los marcadores de plantilla del nombre real del producto.
7. **Pruebas:**
   - reglas de precio del bump;
   - downsell distinto del upsell;
   - precio propuesto no usado sin aprobación;
   - aprobación automática en modo dueño único y manual con 2 miembros;
   - páginas y orden del embudo;
   - nada inventado;
   - multi-tenant;
   - presupuesto de tiempo;
   - corrección de los defectos.

## Fuera de alcance

Procesar pagos o integrar un checkout real, crear pedidos en Dropi, enviar mensajes y gastar.

## Restricciones

Migración solo aditiva. No se lee `.env`. Textos en español.
