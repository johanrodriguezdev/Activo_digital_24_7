# Prompts de imagen

## Fórmula

Escribe los prompts en inglés, en una sola línea o párrafo, en este orden:

1. **Sujeto**: quién o qué. Sé específico en edad, rasgos coherentes con el público latinoamericano, ropa y expresión.
2. **Acción o momento**: qué está pasando (el «antes» con el problema o el «después» con el resultado).
3. **Entorno**: un lugar concreto y creíble (apartamento pequeño de ciudad, oficina en casa, cocina, sofá).
4. **Encuadre**: plano (close-up, medium shot, over-the-shoulder, flat lay o top-down) y ángulo.
5. **Iluminación**: soft natural window light, golden hour, warm practical lamps, clean studio softbox…
6. **Estilo o cámara**: editorial lifestyle photography, shot on 35mm, shallow depth of field o 3D render minimal. Elige uno y mantenlo en todo el embudo para que se vea coherente.
7. **Paleta**: los colores de marca por nombre y hexadecimal, aplicados a objetos, ropa o fondo («accents of deep teal #0F766E and warm sand #E9D8A6»).
8. **Ánimo**: relieved, calm, confident, overwhelmed…
9. **Cierre sin texto**: `no text, no letters, no logos, no watermark`. En Midjourney añade además `--no text, letters, logo`.
10. **Proporción**: según la ubicación (ver la tabla).

**Por qué no va texto:** los generadores deforman las letras, y un titular dentro de la imagen no se puede probar en A/B ni traducir. El texto se pone encima en el diseño. Si la sección necesita espacio para el titular, pídelo en el prompt: `negative space on the left third for headline`.

## Proporciones recomendadas

| Ubicación | Proporción | Parámetro de Midjourney |
|---|---|---|
| Anuncio en feed (Meta) | 4:5 | `--ar 4:5` |
| Historias, Reels o TikTok | 9:16 | `--ar 9:16` |
| Hero de escritorio | 16:9 o 3:2 | `--ar 16:9` |
| Hero móvil y secciones internas | 4:5 o 1:1 | `--ar 4:5` |
| Miniatura de lead magnet o mockup | 1:1 | `--ar 1:1` |

## Qué imagen funciona en cada sección

- **Hook del anuncio:** el momento del problema o un contraste antes/después. La cara humana con emoción detiene el scroll.
- **Hero:** el resultado deseado (la persona tranquila y en control) o el producto en uso, con espacio negativo para el titular.
- **Problema y agitación:** la escena cotidiana del dolor, empática y no exagerada ni ridícula.
- **Mecanismo:** un diagrama o metáfora visual simple, mejor como ilustración o render 3D minimal. Las etiquetas del diagrama se añaden en el diseño.
- **Producto:** para digital, un mockup del curso en laptop y celular (usa la captura real de la plataforma si existe); para físico, **foto real** y, como alternativa, escena de estilo de vida.
- **Beneficios:** escenas del «después», una por beneficio, o íconos simples.
- **Prueba social:** **fotos y videos reales de clientes**, capturas reales de mensajes con permiso o videos selfie. No generes personas que se hagan pasar por clientes. Como mucho, un fondo o un marco.
- **Oferta y stack:** un mockup de todo lo que incluye (digital) o el pack completo en flat lay (físico).
- **Garantía:** un sello o escudo abstracto, sin texto (el texto del sello se pone en el diseño).
- **Urgencia, preguntas frecuentes y CTA final:** suele bastar un fondo liso de marca. Dilo en lugar de forzar una imagen.
- **Upsell y downsell:** imagen del producto superior o del pack.
- **Página de gracias:** una persona celebrando o empezando a usar el producto.

## Ejemplos

**Hero de un curso digital de finanzas:**
```text
Latina woman in her early 30s sitting at a small wooden kitchen table, calmly reviewing a simple budget on her laptop with a cup of coffee, relieved confident smile, modern small city apartment, medium shot from slightly above, soft natural morning window light, editorial lifestyle photography, shot on 35mm, shallow depth of field, color accents of deep teal #0F766E and warm sand #E9D8A6, negative space on the right third for headline, calm and in-control mood, no text, no letters, no logos, no watermark --ar 16:9 --no text, letters, logo
```

**Problema de un producto físico (dolor cervical):**
```text
Latino man in his 40s at a home office desk rubbing the back of his neck with a tired grimace, late evening, laptop glow and warm desk lamp, over-the-shoulder medium shot, realistic editorial photography, muted tones with subtle accents of navy #1E3A8A, empathetic not dramatic mood, no text, no letters, no logos, no watermark --ar 4:5 --no text, letters, logo
```

**Mecanismo (ilustración):**
```text
Minimal 3D render of three translucent glass envelopes floating in a row, each glowing softly in teal #0F766E, sand #E9D8A6 and coral #F97360, clean light grey background, soft studio lighting, isometric view, simple and clear concept illustration, no text, no letters, no numbers, no logos --ar 1:1 --no text, letters, logo
```

## Notas por herramienta

- **Midjourney:** los parámetros (`--ar`, `--no`, `--style raw` para más realismo) van al final.
- **Ideogram:** es bueno con texto, pero aun así no lo uses aquí. Elige el estilo «Realistic» o «Design».
- **DALL·E o ChatGPT:** escribe la proporción en palabras («vertical 4:5 aspect ratio») y repite «no text».
