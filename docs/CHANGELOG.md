# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).

## [Sin publicar]

### Añadido (2026-10-25, «Lanzar embudo» automático con agentes)
- «Lanzar embudo» abre por defecto el camino **«Crear con agentes de IA»**: eliges el tipo de embudo (o dejas que lo recomiende la IA) y el flujo prepara la oferta, espera a que una persona la apruebe y después diseña, redacta y revisa **cada página** del embudo. Todo queda en borrador; nada se publica ni se envía. El formulario manual sigue en la pestaña «Crear páginas para completar a mano».
- El tipo elegido se guarda en el flujo y se conserva al reanudar. El recomendador (instrucciones v2) lo confirma y lo explica, y avisa si no es el recomendado para el tipo de producto. El diseñador (v5) diseña también las páginas de captación y de gracias.
- Pantalla del flujo: «Página N de M» mientras trabaja, tipo de embudo en «Detalles», nota de qué repite «Reanudar» y lista **«Páginas del embudo»** con «Editar» y «Vista completa». Si ya había un flujo en curso, se avisa y no se crea otro.
- Si un paso no cabe en el tiempo que le queda a la tarea, el flujo continúa en otra tarea (relevo). Sin migración.

### Añadido (2026-10-25, eliminar, archivar y restaurar campañas)
- **Eliminar campaña** (tarjeta «Estado» de la ficha): solo borradores o archivadas sin pedidos, gastos ni visitas reales y sin resultados registrados en sus variantes. Se borran sus variantes y sus eventos de prueba o demo. Los pedidos y gastos de prueba se conservan, pero quedan sin campaña. Si no se puede borrar, la ficha explica el motivo y recomienda archivar.
- **Restaurar como borrador** las campañas archivadas. Archivar una campaña activa o pausada explica que antes hay que marcarla como terminada.
- **Lista de campañas**: casillas con «marcar todas», barra «Con las marcadas: Archivar / Restaurar / Eliminar» y acciones por fila, como en Páginas y Embudos. Se aplican una a una (máximo 100) y el mensaje explica las omitidas. Solo personas con permiso de escritura (no agentes); cada cambio se audita con riesgo 2. Sin migración.
- En móvil las columnas secundarias se ocultan para que la tabla no necesite desplazamiento horizontal. El filtro dice «Sin archivar».

### Cambiado (2026-10-25, casillas y confirmaciones de las listas)
- En móvil, las casillas de las listas de Campañas, Páginas y Embudos tienen una zona táctil de unos 40 × 40 px (componente `RowCheckbox` compartido y «marcar todas»). Desde `sm` no cambia nada.
- Las confirmaciones en bloque usan el singular cuando solo hay una marcada («¿Archivar 1 campaña?» en lugar de «1 campañas»).
- En una campaña archivada ya no se pueden aprobar, archivar ni editar sus variantes; se pueden seguir registrando resultados.

### Retirado (2026-10-25, Arena en vivo)
- Se retiró la «Arena en vivo» (`/agentes/arena`) y la «Repetición» de ejecuciones para mantener una apariencia profesional. Se quitaron la entrada del menú, los enlaces en «Agentes IA» y en el detalle de una ejecución, los estilos y sus pruebas. El historial de ejecuciones sigue en «Agentes IA». No llegó a publicarse y no hubo cambios en la base de datos.

### Añadido (2026-10-25, acciones desde las listas)
- **Acciones por fila** en las listas de páginas y de embudos: «Archivar», «Restaurar» y «Eliminar», con las mismas reglas y confirmaciones que en la ficha. En móvil esta columna se oculta y se usan las casillas.
- **Acciones en bloque**: casillas (con «marcar todas») y la barra «Con las marcadas: Archivar / Restaurar / Eliminar». Se aplican una a una con sus reglas. Las que no cumplen se omiten y el mensaje explica por qué, por ejemplo «"Tres" tiene visitas reales». Máximo 100 a la vez, solo personas (no agentes). Cada cambio queda auditado.
- `ActionForm` admite un mensaje de confirmación por botón (`data-confirm`, con «{n}» = casillas marcadas). Las acciones que borran confirman con un botón rojo.

### Cambiado (2026-10-25, vista previa del editor)
- Los márgenes verticales de las secciones y la barra de compra fija del móvil dependen ahora del ancho de la propia página (consulta de contenedor), no del de la ventana. En el panel estrecho del editor y en la vista «Móvil» se ven como en un teléfono.

### Añadido (2026-10-25, eliminar páginas y embudos)
- **Eliminar página** (botón en la tarjeta «Publicación» del editor): solo para borradores o páginas archivadas, sin visitas reales ni campañas enlazadas. Se borran sus secciones y sus eventos de prueba o demo. Si estaba en un embudo, los demás pasos se renumeran y se vuelve al embudo.
- **Eliminar embudo** (botón en la cabecera del embudo): borra el embudo y todas sus páginas, solo si todas se pueden borrar. Si no, no se borra nada y se explica qué página lo impide (publicada, pendiente de aprobación o con visitas reales). En ese caso conviene archivar para conservar el historial.
- En ambos casos se pide confirmación, solo puede hacerlo una persona con permiso de escritura (no un agente), y queda registrado en la auditoría con riesgo 2. No hay migración de esquema.

### Cambiado (2026-10-25, diseño visual de las páginas de venta)
- Nuevo diseño de las páginas, inspirado en páginas de producto de respuesta directa: franjas de fondo alternas a todo el ancho, portada con imagen del producto a la izquierda y precio, botones grandes con flecha, beneficios en tarjetas con icono (los elementos «Título: texto» muestran el título en negrita), bloques de imagen y texto que alternan de lado, pasos numerados grandes, «Qué incluye» en dos columnas, bonos en tarjetas, tarjeta de precio destacada con bonos y garantía, sello de garantía, preguntas en acordeón y llamada final sobre el color de acento.
- **Barra fija de compra en el móvil** (página pública y vista completa) con el precio y el botón de la sección de precio. No aparece en el editor ni si el botón no tiene un enlace seguro.
- Solo con datos reales: el precio, «Con garantía» e «Incluye N bonos» salen de la oferta aprobada y solo se muestran si existen. No hay reseñas, contadores de clientes, precios tachados ni cuentas atrás.
- Nuevo tema **«Tintado»**, que colorea las franjas con el color de acento. Los anchos son mayores (estrecho 3xl, normal 5xl, ancho 6xl) y los textos largos limitan su propio ancho. Las cuadrículas se adaptan al número de elementos y cada franja mide su propio ancho, así que se ven igual en el editor y en la página.
- Las secciones de imagen o video sin una dirección válida ya no dejan una franja vacía.
- El diseñador de página (prompt v4) conoce el tema nuevo.

### Añadido (2026-10-25, imágenes y vista completa)
- **Vista completa** (`/vista-previa/paginas/<id>`): abre cualquier página, también en borrador, a pantalla completa en otra pestaña y sin el menú de la app. Solo para miembros de la organización; no se indexa y no cuenta visitas ni registra contactos. Enlaces en el editor, en la ficha del embudo y en el resultado del flujo de IA.
- **Imágenes del producto en las páginas**: la portada admite una imagen (se muestra en dos columnas) y la sección de imagen puede usar las imágenes del producto. El editor muestra un selector con miniaturas («Principal», el resto, «Sin imagen» u «Otra URL») y, si el producto no tiene imágenes, enlaza a su ficha para subirlas.
- El flujo «Crear embudo con IA» coloca las imágenes del producto **sin IA**: la principal en la portada de venta y captación y otra en la sección de imagen (que se activa). Nunca pisa una imagen ya elegida. Si el producto no tiene imágenes, el paso de diseño lo indica.
- Las imágenes subidas se guardan en la sección como referencia `producto:<id>`, no como URL. En la página pública se sirven por `/p/<org>/<página>/imagen/<id>` solo si la página está publicada, la imagen es de su producto y una sección activa la usa; en cualquier otro caso, 404. Usa las mismas cabeceras que `/api/archivos`, con caché pública de 5 minutos. No se publica una página que use una imagen que ya no está en el producto.

### Añadido (2026-10-25, embudos con IA)
- **Crear embudo con IA** (antes «Crear página de venta con IA»): tras aprobar la oferta, un agente nuevo, el **recomendador de embudo**, elige la plantilla de embudo según el tipo de producto (físico → venta y gracias; digital → captación, venta y gracias; servicio → solicitud y gracias). El flujo crea todas las páginas del embudo en borrador y enlazadas, el diseñador ajusta la página principal, el redactor escribe cada página y el revisor las revisa todas. Al reanudar, no se vuelven a redactar las páginas ya redactadas. El flujo tiene ahora 6 pasos; los flujos anteriores se leen con el paso «Embudo» omitido y siguen creando una sola página (sin migración).
- **Valores estimados**: si falta un dato operativo (plazo de entrega o de respuesta, zonas de envío, formato del servicio, canal de contacto), el redactor escribe un valor habitual y lo declara. Se muestra como aviso «Valor estimado por la IA» en la sección hasta que una persona la guarde, y la ficha del embudo cuenta los que faltan por confirmar. Nunca se estiman precios, descuentos, garantías, bonos, testimonios, certificaciones, clientes ni resultados (se rechaza la salida).
- Ficha del embudo: formulario **Enlace de pago** (https), que lo pone en los botones de compra de las páginas de venta en borrador. Lo indica siempre una persona y queda auditado (`funnel.checkout_url`).
- El diseñador de página acepta las plantillas de captación cuando el embudo empieza por una (con el formulario siempre activo).

### Corregido (2026-10-25)
- El paso de diseño fallaba con «La sección … no pertenece a la plantilla elegida» cuando el modelo mezclaba secciones de varias plantillas: ahora se corrige la forma de la salida antes de validarla.

### Añadido (2026-10-25)
- **Crear página de venta con IA** (ficha del producto → `/productos/<id>/pagina-ia/<flujo>`): flujo por pasos (oferta con el estratega → aprobación humana → diseño → redacción → revisión de afirmaciones) que se ejecuta en segundo plano (job `sales-page.flow`), se detiene para que una persona apruebe la oferta, se puede reanudar o cancelar y se actualiza solo cada 3 s. Nunca publica ni aprueba por sí mismo; lo simulado se marca como «IA simulada».
- Agentes nuevos: diseñador de página (elige plantilla según el tipo de producto) y revisor de afirmaciones. Sus avisos aparecen en el editor de la página, en la sección afectada, y desaparecen al guardarla.
- Ficha del embudo: bloque «Redacción con IA» con el resultado de la última redacción; las páginas omitidas por falta de oferta aprobada ofrecen «Crear página de venta con IA» o «Crear oferta».
- `/tareas` muestra el resultado de la redacción de embudos y del flujo de página en texto legible, con enlace al embudo o al flujo.
- Migración `20261025120000_sales_page_flow` (solo añade la tabla `SalesPageFlow` y el tipo `SalesPageFlowStatus`).

### Corregido (2026-10-25)
- A 390 px, la tabla «Resultados por paso» del embudo ya no desborda la página: los textos `sr-only` de las celdas escapaban del contenedor con desplazamiento (`.table-scroll` ahora es `position: relative`).
- Flujo de página de venta: cancelarlo mientras un paso está en curso ya no se pierde. El flujo queda cancelado, sin marcarse como fallido ni crear la página (revisión de QA, D-1). En móvil, la cabecera del flujo ya no deja un «·» colgado.
- En desarrollo, el cliente de Prisma guardado entre recargas se recrea si `prisma generate` añadió modelos (antes daba «Cannot read properties of undefined» hasta reiniciar `npm run dev`).

### Añadido (2026-10-24)
- **Proveedores** (`/proveedores`): alta, edición, ficha con sus productos y borrado solo si no tienen productos. País, web y plazo de entrega por defecto.
- **Abastecimiento del producto**: origen (propio, dropshipping, bajo pedido o digital), proveedor (o crear uno nuevo en el mismo formulario), referencia del proveedor, plazo de entrega, país de envío, umbral de stock bajo y hasta 10 enlaces al proveedor. Botón «Marcar coste como comprobado hoy» y aviso cuando el coste del proveedor lleva tiempo sin revisarse.
- **Rentabilidad por producto**: comisión de pago, coste de publicidad por venta, margen después de publicidad y precio de equilibrio, calculados con `Decimal`. Si falta un dato, se indica cuál en lugar de inventarlo.
- **Imágenes de producto**: subida de JPG, PNG y WebP (máximo 5 MB y 10 por producto) o por URL `https`, imagen principal, texto alternativo y borrado. Los archivos se guardan en local (`FILE_STORAGE_DIR`) y solo los ve la organización dueña.
- **Ficha de producto con pestañas**: Resumen, Precio y costes (con el historial de precio y coste, sacado de la auditoría), Proveedor y enlaces, Imágenes, Variantes (stock editable) y Ventas (REAL y TEST separados).
- **Listado de productos**:
  - búsqueda por nombre o SKU;
  - filtros por categoría, proveedor, origen, disponibilidad, tipo y estado;
  - orden por precio o margen;
  - aviso y filtro de stock bajo;
  - vista en tabla o cuadrícula con miniatura.
- **Duplicar producto**: crea «Copia de …» en borrador con sus datos, variantes, enlaces e imágenes externas (las imágenes subidas no se copian).
- **Exportar CSV** del listado con los filtros aplicados (hasta 5000 filas, auditado). Las celdas de texto que empiezan como una fórmula se neutralizan; los números se exportan como números.
- Migración `20261024223431_products_sourcing_media` (solo añade columnas, una tabla y un tipo).
- Página 404 propia en español con enlace al panel.

### Corregido (2026-10-24, revisión de QA de productos)
- La subida de imágenes devuelve el código HTTP correcto (403, 404, 409 o 429) en lugar de 400 para todo error del servicio.
- El bloque «Añadir variante» ya no se cierra tras añadir la primera variante, así que el mensaje de confirmación sigue visible.
- En la cuadrícula a 390 px, el porcentaje de margen ya no se parte en dos líneas.

### Cambiado (2026-10-25)
- Barra lateral contraída: se quita el botón de expandir; ahora se expande pulsando el logo. Expandida, conserva el botón «Contraer menú». Ctrl+B sigue funcionando.

### Corregido (2026-10-25)
- Las iniciales de organizaciones y usuarios ignoran signos: «Café en Casa (demo)» muestra «CD» en lugar de «C(».

### Cambiado (2026-10-24)
- **Sistema visual compartido**:
  - fuente Inter alojada en la propia app (solo en la aplicación y el acceso; la página pública de venta conserva su fuente);
  - tokens de superficie (fondo, borde, radio y sombra de tarjeta) que comparten tarjetas, cifras, tablas y avisos.
- **Controles**: campos, selectores y botones de 40 px de alto y alineados entre sí; botón pequeño para acciones de tabla y de tarjeta.
- **Filtros**: en el móvil, la barra de filtros se ordena en una rejilla de dos columnas.
- **Cabeceras de página**:
  - icono visible también en el móvil;
  - línea de metadatos (tipo y estado con punto de color en la ficha de producto);
  - pestañas en Administración y en Embudos (activos y archivados).
- **Tarjetas**:
  - admiten icono y descripción;
  - ya no se estiran hasta la altura de la tarjeta vecina.
- **Cifras**: las de aviso y alerta llevan franja e icono, además del borde.
- **Avisos**: llevan un icono distinto según el tono.
- **Tablas**:
  - en el móvil se ocultan las columnas secundarias y aparece una sombra lateral cuando hay contenido desplazable;
  - los nombres son enlaces destacados (también en contactos);
  - una sola línea entre filas: se quitó el separador duplicado de las 25 tablas que lo repetían.
- **Ficha de producto**:
  - las cifras van primero;
  - «Embudos de este producto» pasa a la columna lateral.

### Cambiado (2026-10-21)
- **Menú lateral más sobrio**:
  - iconos de 16 px con trazo fino y texto de 13 px;
  - líneas separadoras a todo el ancho entre la cabecera, la organización, cada grupo de navegación y el usuario;
  - la página activa se marca con una barra de color en el borde y un fondo suave;
  - logotipo, organización y avatar más compactos;
  - ancho de 240 px expandido y de 64 px contraído; el cajón del móvil tiene la misma estructura.

### Añadido (2026-10-20)
- **Menú lateral nuevo**:
  - se contrae a solo iconos con su botón o con Ctrl/⌘ + B; la preferencia se guarda en una cookie (`aros_sidebar`) y el servidor ya pinta el ancho correcto al recargar;
  - iconos por sección, indicador de la página activa (Seguimientos ya no marca también Prospectos) y cajón con fondo oscurecido en el móvil;
  - nombre y email del usuario abajo, con un menú: Mi cuenta, Configuración (solo quien puede administrar) y Cerrar sesión;
  - selector de organización cuando la persona pertenece a varias.
- **Mi cuenta** (`/cuenta`): cambio de nombre (auditado), cambio de contraseña (pide la actual, cierra las demás sesiones y no devuelve lo escrito), lista de organizaciones con cambio de organización y resumen de la configuración.
- **Panel rediseñado**: saludo según la hora de la zona horaria de la organización, accesos rápidos, pendientes con icono y resumen de la configuración del espacio de trabajo.
- **Listados**: recuento de resultados con «Limpiar filtros», y estado «Sin resultados» distinto de «todavía no hay nada» (productos, ofertas, páginas, campañas, contactos e investigaciones). Si se alcanza el tope de 200 filas, se avisa en lugar de presentarlo como total.

### Cambiado (2026-10-20)
- Cabeceras de página con el icono de su sección y, en fichas y formularios de creación, un enlace de vuelta al listado.
- Estados vacíos con icono, tablas más aireadas con resaltado de fila, buscadores con lupa y etapas de prospectos con color.
- El indicador de desarrollo de Next se muestra abajo a la derecha para no tapar el menú de usuario.

### Cambiado
- **Formularios rediseñados** en toda la aplicación:
  - campos con borde suave, foco con anillo de color, estado de error en rojo y selectores, búsquedas y colores con estilo propio;
  - formularios largos divididos en secciones con título y explicación (contactos, prospectos, campañas, embudos, páginas, conversaciones, productos, ofertas, pedidos, investigaciones y administración);
  - barra de acciones fija al pie, con una nota de qué ocurre al guardar;
  - formularios secundarios plegables («Añadir fuente», «Escribir una variante a mano»…) con indicador «+»;
  - barras de filtros unificadas en los listados;
  - pantallas de entrada y registro a dos columnas.
- **Comportamiento de los formularios**:
  - confirmación en un diálogo propio en lugar del aviso del navegador;
  - al fallar la validación, un aviso general, el error junto a cada campo, el foco en el primer campo con error y los valores escritos se conservan (también en el formulario público de captación);
  - botón para mostrar u ocultar la contraseña, contador de caracteres, interruptores y filas repetibles;
  - los campos se atenúan y el botón indica el envío mientras se procesa.

### Corregido
- Los formularios de nueva página y nuevo embudo conservan la plantilla elegida cuando la validación falla.
- La ficha de producto ya no dice «no hay coste unitario registrado» cuando se indicó 0: avisa solo si todos los costes por unidad suman 0, y explica qué registrar.
- Los botones de la cabecera de cada pantalla ya no parten su texto en dos líneas.
- Aprobaciones muestra el nombre de quien hizo la solicitud, en lugar de «persona».

### Añadido
- **Embudos** (`/embudos`):
  - seis plantillas: captación → gracias, captación → venta → gracias, evento → gracias, venta → gracias, producto físico → gracias y solicitud de servicio → gracias. Cada una indica para qué tipos de producto se recomienda;
  - crean todas las páginas en borrador, ya enlazadas;
  - se pueden añadir, ordenar y quitar pasos, y archivar el embudo;
  - «Probar embudo» lo recorre en modo prueba.
- **Lanzar un producto** (botón en la ficha del producto o `/embudos/nuevo`): asistente de dos pasos que recomienda la plantilla según el tipo de producto (digital, físico o servicio) y, en un solo envío:
  - crea el embudo con sus páginas en borrador;
  - pone el enlace de pago o de pedido (solo `https`, por ejemplo una pasarela o WhatsApp) en los botones de compra;
  - opcionalmente crea una campaña en borrador con UTM hacia el primer paso (sin presupuesto ni anuncios);
  - opcionalmente encola la redacción con IA de todas las páginas.
  La campaña se valida antes de crear nada, para no dejar el embudo a medias.
- **Duplicar un embudo** (botón «Duplicar» en la ficha del embudo): copia sus páginas en borrador, con orden, diseño, secciones y botones, para el mismo producto o para otro. Si es otro producto:
  - se quitan los enlaces externos (o se sustituyen por el nuevo enlace de pago), las imágenes, los videos y el SEO del original;
  - los textos quedan marcados «para revisar» y no se publican hasta que una persona los guarde o los redacte la IA;
  - se puede encolar la redacción con IA de las copias.
- **Lista de publicación del embudo**: muestra qué le falta a cada página en borrador y permite solicitar de una vez la publicación de las que están listas. Si la organización exige aprobación, cada página queda pendiente de una persona.
- Plantillas de página «Producto físico» y «Solicitud de servicio» (esta pide el teléfono, opcional).
- **Métricas por paso**: visitas, clics, registros y paso a paso entre etapas, con periodo y datos REAL o TEST por separado. No usan cookies y no cuentan robots ni al equipo.
- **Páginas**:
  - seis plantillas y tres tipos (venta, captación y gracias);
  - nuevas secciones: pasos, formulario de captación, imagen, video (YouTube y Vimeo), garantía y bonos (estas dos salen de la oferta aprobada);
  - añadir, duplicar y quitar secciones, y duplicar páginas;
  - diseño: tema, color de acento con contraste automático, tipografía y ancho;
  - SEO e imagen para redes;
  - vista previa de escritorio y móvil.
- **Formulario de captación público**:
  - consentimiento explícito y política de privacidad obligatoria (en Administración);
  - crea el contacto, el prospecto y una tarea, y lleva al siguiente paso conservando los UTM;
  - campo trampa y límites por IP y por email.
- Atribución de visitas y registros a campañas por `utm_campaign`.
- **Primeros pasos** en el Panel: cinco pasos para lanzar un producto (privacidad, producto, oferta aprobada, embudo publicado y prueba del formulario). Se marcan solo con datos guardados y la tarjeta desaparece al completarlos.
- **Botón de compra en la sección de precio** de las plantillas de venta: recibe el enlace de pago del asistente, igual que la portada y el cierre.
- **Copywriter** (instrucciones v4; la v4 añade el texto del botón de compra en la sección de precio):
  - escribe también listas (beneficios, pasos, preguntas frecuentes) y textos de botón;
  - recibe el tipo de página y redacta captación y gracias sin oferta, sin tocar precio, condiciones, garantía ni bonos;
  - nunca escribe enlaces, y rechaza las salidas que los incluyan;
  - dentro de un embudo, recibe su paso, el total y el tipo y título del paso siguiente, para que botones y textos sean coherentes con el recorrido (v3). Las organizaciones con una versión anterior activa la conservan hasta que activen la nueva.
- **Agentes**: si las instrucciones del código son más nuevas que las de la organización, la ficha del agente lo indica y permite copiarlas como versión inactiva para revisarlas y activarlas.
- **Redactar todo el embudo con IA**: tarea en segundo plano `funnel.copywrite` que redacta en orden las páginas en borrador del embudo. Omite las publicadas y las de venta sin oferta aprobada, y no publica ni cambia enlaces.
- Enlace especial `#siguiente` en los botones, y redirección de clics sin redirección abierta.
- Pruebas: 144 en 17 archivos (antes 111).

### Seguridad
- Cabeceras `Content-Security-Policy` (videos solo de YouTube y Vimeo) y `Strict-Transport-Security` (solo fuera de desarrollo).
- Los envíos con el email de un contacto existente no lo modifican ni le añaden consentimientos: se crea una tarea de verificación.
- Los límites de solicitudes se guardan en PostgreSQL con claves HMAC, sin IP ni email en claro.

## [0.1.0] - 2026-10-18 (sin publicar)

Primera versión de desarrollo local. **No está lista para producción.**

### Añadido
- **Plataforma**:
  - monolito modular con Next.js 16, React 19, Prisma 7 y PostgreSQL;
  - clúster local propio en el puerto 5433;
  - `npm run setup`.
- **Cuentas**: registro e inicio de sesión (Better Auth), una organización por usuario, roles OWNER/ADMIN/MEMBER/VIEWER, aislamiento por organización y auditoría.
- **Productos**: categorías, proveedores, variantes y costes.
- **Investigación**: hallazgos separados en hecho, inferencia e hipótesis, con fuentes, competidores y experimentos de validación.
- **Ofertas**: versionadas, con flujo de estados y aprobaciones.
- **IA**:
  - proveedores intercambiables (simulado, Anthropic, OpenAI, DeepSeek, OpenRouter y Ollama);
  - tarifas registradas a mano, con fecha de verificación;
  - presupuestos y registro de consumo.
- **Agentes**: ocho agentes y un coordinador sin recursión, con instrucciones versionadas, entradas y salidas tipadas, límites e historial.
- **Ventas**:
  - páginas de venta con plantilla, vista previa y publicación pública en `/p/<organización>/<slug>`;
  - CRM: contactos, empresas, consentimientos, prospectos, embudo, interacciones, tareas y fusión de duplicados;
  - simulador de conversaciones con el asistente de ventas.
- **Finanzas**: pedidos, pagos, devoluciones y gastos, con rentabilidad por moneda y datos reales, de prueba y estimados por separado.
- **Campañas**: UTM, variantes y resultados, sin gasto automático.
- **Tareas**: cola en PostgreSQL con worker, reintentos, deduplicación, recuperación y tareas programadas.
- **Administración**: configuración, miembros, tarifas de IA, estado de integraciones (sin revelar claves) y visor de auditoría.
- **Integraciones**: contratos de email, mensajería, pagos, tienda online, archivos y analítica, todavía sin adaptadores.
- **Datos de ejemplo**: carga de datos DEMO opcional (`SEED_DEMO_ORG`), idempotente.
- **Calidad**: 111 pruebas de integración y la documentación de `docs/`.

### Limitaciones conocidas
- No se envían emails ni mensajes, y no hay pagos en línea.
- El analista de resultados no tiene botón en Analítica.
- Faltan las cabeceras de seguridad, el límite de solicitudes fuera de la autenticación, la verificación de email, la recuperación de contraseña, el derecho de supresión y la política de conservación de datos.
- No hay pruebas de recorrido completo en el navegador.
