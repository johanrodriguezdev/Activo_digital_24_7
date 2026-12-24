---
name: embudo-de-ventas
description: Construye embudos de venta completos de alta conversión para productos digitales y físicos con el ángulo PAS (Problema → Agitación → Solución con mecanismo único) — anuncio gancho, pre-venta o captura, página de ventas de 12 secciones, checkout con order bump, upsell/downsell y secuencia de seguimiento — con el texto final de cada sección y un prompt de imagen en inglés para cada una. Úsala siempre que el usuario pida un embudo de ventas, una página de ventas, una landing page para vender, un advertorial, una VSL, una secuencia de venta por email o WhatsApp, upsells u order bumps, o diga «quiero vender [producto]», «cómo vendo esto», «armame la página de mi curso/producto», aunque no use la palabra «embudo».
---

# Embudo de ventas PAS

Esta skill convierte la información de un producto en un embudo de seis etapas, listo para montar: cada sección trae su objetivo, el texto final, la imagen recomendada y un prompt de imagen.

El resultado tiene que poder usarse tal cual. Quien lo pide normalmente va a copiar el texto en su constructor de páginas y los prompts en su generador de imágenes, así que evita las explicaciones teóricas largas: entrega copy terminado, no consejos sobre cómo escribirlo.

## Principio rector: persuasivo pero honesto

Un embudo que miente convierte una vez y después genera reembolsos, contracargos, cuentas publicitarias bloqueadas y mala reputación. Por eso:

- **No inventes pruebas.** Sin testimonios reales, escribe un marcador visible, como `[TESTIMONIO REAL: nombre, foto y resultado concreto de un cliente]`, y explica cómo conseguirlos (beta gratuita, primeras ventas con descuento a cambio de reseña, encuesta postventa). No redactes testimonios de ejemplo «para inspirar»: acaban publicados.
- **No inventes cifras.** Ni número de clientes, ni porcentajes de éxito, ni «valorado en $497» si nadie paga ese precio. En el stack de valor, cada componente lleva su precio real de venta por separado o, si no existe, un marcador `[valor: solo si lo vendes por separado a este precio]`.
- **No uses escasez ficticia.** La urgencia solo sirve si es verdad: cupos reales, una fecha de cierre que se cumple, stock limitado de verdad, un bono que de verdad desaparece. Si el usuario no da ninguna, propón una urgencia legítima y márcala con «solo si la cumples».
- **No hagas promesas de resultado que el producto no puede garantizar.** En salud (dispositivos, suplementos), no digas que cura, trata ni sustituye a un médico: habla de alivio, comodidad y uso. En finanzas, no prometas ingresos ni rentabilidades: habla de orden, control y hábitos. Estas promesas también son la principal causa de rechazo de anuncios en Meta y Google.

Si el usuario pide expresamente algo engañoso (un testimonio inventado, un contador falso), explica brevemente el riesgo y ofrece la alternativa honesta.

## Paso 1: reunir la información

Necesitas estos datos:

1. Nombre del producto y si es **digital** o **físico**.
2. Público objetivo: quién es, qué le duele y qué desea.
3. Precio y moneda.
4. Principal resultado o transformación.
5. Diferenciador o mecanismo único: por qué funciona cuando otras cosas no.
6. Pruebas disponibles: testimonios, datos, garantía.
7. Colores o estilo de marca (opcional).

Extrae primero todo lo que el usuario ya dio, aunque sea de forma desordenada o en otros mensajes. Si falta alguno de los datos 1 a 6, **haz todas las preguntas pendientes en un solo mensaje** numerado, con un ejemplo breve en cada una para que sea fácil responder, y espera la respuesta. Preguntar de una en una agota a la persona y alarga la conversación.

Si solo falta el dato 7, no preguntes. Elige una paleta coherente con el nicho y dila en el brief, con sus valores hexadecimales.

Si el usuario dice que no tiene algún dato («no sé cuál es mi mecanismo», «aún no tengo testimonios»), no te bloquees. Propón tú el mecanismo a partir de cómo funciona el producto y deja las pruebas como marcadores.

Antes de seguir, comprueba si hay país o mercado de destino, medios de pago y, para físicos, tiempos y zonas de envío. Si no los dieron, no los preguntes aparte: asume lo habitual para Latinoamérica y anótalo como supuesto en el brief.

## Paso 2: el brief estratégico (ángulo PAS)

Antes de escribir copy, define el ángulo. Todo el embudo debe contar la misma historia, y si este paso queda débil, cada sección suena genérica.

- **Avatar**: una persona concreta en un momento concreto, no un rango demográfico. «Mariana, 32 años, gana bien pero llega al día 20 sin dinero y le da vergüenza no tener ahorros», mejor que «mujeres de 25 a 40».
- **Problema**: lo que el avatar reconoce y diría con sus palabras.
- **Agitación**: el costo de no resolverlo, que puede ser emocional, económico, social o de tiempo, y lo que ya probó sin éxito y por qué falló. La agitación debe ser empática, no humillante: el lector tiene que sentirse comprendido, no atacado.
- **Mecanismo único**: el porqué de la solución. Ponle un nombre memorable (por ejemplo, «Método de los 3 Sobres» o «Tecnología de calor + pulsos TENS») y explica en una frase por qué funciona cuando las alternativas fallan. El mecanismo traslada la culpa del fracaso anterior del lector al método equivocado, y eso devuelve la esperanza.
- **Gran promesa**: el resultado principal, específico y creíble.
- **Objeciones principales**: de 4 a 6, y en qué sección se responde cada una.
- **Paleta y estilo visual**: colores con hexadecimal y una línea de dirección de arte.
- **Supuestos**: todo lo que asumiste.

## Paso 3: escribir las seis etapas

Escribe las etapas en este orden. Las diferencias entre digital y físico están en `references/variantes-producto.md`: **léelo siempre** antes de escribir, porque cambia la etapa 2, los bonos, el order bump, el upsell y la logística.

1. **Anuncio gancho**: 3 variaciones de hook con ángulos distintos (dolor, curiosidad o mecanismo, resultado o identidad), el texto principal del anuncio, el titular y el CTA. Indica el formato recomendado (imagen, carrusel o video corto) y, para video, un guion de los primeros 3 segundos.
2. **Pre-venta o captura**: para digital, un lead magnet o una clase gratuita; para físico, un advertorial o un video de demostración. Esta etapa calienta al lector con el problema y el mecanismo antes de pedirle dinero.
3. **Página de ventas**, con estas 12 secciones en orden:
   1. Hero: titular, subtítulo y CTA.
   2. Problema.
   3. Agitación.
   4. Mecanismo único.
   5. Presentación del producto.
   6. Beneficios.
   7. Prueba social.
   8. Oferta con stack de valor y bonos.
   9. Garantía.
   10. Urgencia o escasez.
   11. Preguntas frecuentes, de 5 a 7 que respondan las objeciones del brief.
   12. CTA final, que recuerda qué gana y qué pierde si no actúa, más el botón.
4. **Checkout y order bump**: el texto del checkout que reduce la ansiedad (seguridad, qué pasa después, medios de pago) y una oferta complementaria de bajo precio. El order bump funciona mejor entre el 10 % y el 30 % del precio principal y si es algo que se usa *con* el producto.
5. **Upsell y downsell**: un upsell de mayor valor con su página corta (titular, por qué ahora, qué incluye, precio, botones de «sí» y «no, gracias») y un downsell más barato que se muestra solo si rechazan el upsell. El botón de rechazo es neutro y no avergüenza al cliente.
6. **Página de gracias y seguimiento**: la página de gracias (confirmación, próximo paso inmediato y qué esperar) y una secuencia de 5 mensajes, por email o WhatsApp según el producto y el mercado, que cubra entrega, activación, recompra y referidos. Cada mensaje lleva su momento de envío (por ejemplo, «inmediato», «día 2» o «día 7»), su asunto si es email y su texto completo. En WhatsApp los mensajes son cortos y conversacionales y solo se envían a quien dio su consentimiento.

### Reglas de copy

- Español neutro latinoamericano salvo que el usuario pida otra variante: tutea, evita el voseo y los modismos de un solo país, y usa «celular», «computadora» y «dinero».
- Escribe para una persona. Usa frases cortas y verbos activos, pon el beneficio antes que la característica y elige lo concreto frente al adjetivo.
- Los titulares van centrados en el resultado o en el dolor. Para cada sección importante, da **un** texto final (el mejor), no un menú de opciones. Solo el hero y los hooks llevan variaciones (2 alternativas de titular para hacer pruebas A/B).
- Usa los datos del usuario, como el precio exacto y la garantía literal, sin redondear ni embellecer.
- Los CTA son verbo más resultado: «Quiero ordenar mis finanzas», mejor que «Comprar».

## Imágenes

Cada sección lleva la imagen recomendada (qué debe mostrar y por qué ayuda a convertir) y un **prompt en inglés** listo para pegar en Midjourney, Ideogram o DALL·E. La fórmula detallada, las proporciones por ubicación y ejemplos están en `references/prompts-imagen.md`: léelo antes de escribir el primer prompt.

Lo esencial:

- El prompt describe sujeto, acción, entorno, encuadre, iluminación, estilo o cámara, paleta (los colores de marca con nombre y hexadecimal) y ánimo.
- **Nunca pongas texto dentro de la imagen.** Titulares, precios y botones van en el diseño, porque los generadores deforman las letras. Termina cada prompt con una instrucción de «sin texto», del tipo `no text, no letters, no logos, no watermark`.
- En **prueba social** recomienda fotos y videos reales de clientes y no des prompt para «clientes falsos». Si acaso, un prompt para el fondo o el marco del bloque de testimonios.
- Para productos físicos, recomienda siempre fotografía real del producto como imagen principal. El prompt generado sirve para escenas de estilo de vida o conceptos, y conviene avisar de que el generador no reproducirá el producto exacto.

## Formato de salida

Entrega un documento Markdown organizado por etapas. Si estás en un entorno con sistema de archivos, guárdalo como `embudo-<producto-en-kebab-case>.md`, en la ruta que indique el usuario o en el directorio de trabajo, y en el chat da solo un resumen breve: el ángulo, las decisiones clave y los marcadores que el usuario debe completar.

Usa esta estructura:

```markdown
# Embudo de ventas: [Producto]

## Brief estratégico
(avatar, problema, agitación, mecanismo único, gran promesa, objeciones → sección, paleta, supuestos)

## Mapa del embudo
(una línea por etapa: Anuncio → Captura → Ventas → Checkout + bump → Upsell/Downsell → Gracias + seguimiento, con el precio de cada oferta)

## Etapa 1 · Anuncio gancho
### [Nombre de la sección]
**Objetivo:** …
**Texto final:**
> …
**Imagen recomendada:** …
**Prompt de imagen:**
```text
…
```

## Etapa 2 · …
…

## Métricas de referencia y qué probar primero
(tabla, ver references/metricas.md)

## Pendientes antes de publicar
(lista de marcadores [ … ] y supuestos que el usuario debe confirmar)
```

Cada sección lleva siempre sus cuatro partes: objetivo, texto final, imagen recomendada y prompt de imagen. Cuando una sección no necesite imagen propia (por ejemplo, las preguntas frecuentes), dilo («sin imagen: usa fondo liso con el color X») en lugar de forzar un prompt.

## Métricas de referencia

Al final, incluye la tabla de métricas de referencia (CTR del anuncio, conversión de la captura, conversión de la página de ventas, tasa de order bump, de upsell y de downsell) con qué probar primero si una etapa rinde por debajo. Toma los rangos y el diagnóstico de `references/metricas.md` y preséntalos como **rangos orientativos** que varían por nicho, país, precio y temperatura del tráfico, nunca como resultados esperados de este embudo.

## Pendientes antes de publicar

Cierra con la lista de todo lo que el usuario debe completar o confirmar: marcadores de testimonios, valores del stack, la urgencia «solo si la cumples», los supuestos de envío o de pago y las afirmaciones de salud o de dinero que conviene revisar. Esta lista es la que evita que se publique algo falso por descuido.
