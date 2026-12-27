# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).

## [Sin publicar]

### Añadido (2026-12-26, vender de verdad: calidad, contra entrega y diseño premium)
- **Editor de calidad** (paso `quality`, agente `page-editor`): lee cada página como un comprador, la hace reescribir hasta dos veces y vuelve a comprobar sus afirmaciones. Lo que la ficha no responde se le pregunta a la persona; sus respuestas se guardan en el producto y mejoran la página.
- **Qué falta para vender**: ruta en el Centro de mando con foto, datos, publicación, pedido de prueba, dominio, anuncios y primer pedido.
- **Pedido contra entrega** en la propia página: crea contacto, consentimientos, prospecto, pedido PENDIENTE al precio aprobado y la tarea de confirmarlo. No hace falta enlace de pago.
- **Política de privacidad básica** alojada en `/p/<organización>/politica-de-privacidad` con el contacto que indica la persona. Migración aditiva `20261226200000_privacy_contact` (2 columnas).
- **Tema Premium**, por defecto en las páginas de la IA: portada oscura, paneles claros y colores con contraste calculado.
- Foto del producto y vista previa de la página (escritorio y móvil) dentro del Centro de mando; confirmación de los datos estimados sin salir de él.

### Corregido (2026-12-26, lanzamientos)
- El precio que escribe la persona se aplica también a un producto que ya existe: actualiza la ficha y crea una versión de la oferta.
- Los agentes ya no reciben horarios, políticas ni notas internas del proveedor.
- El precio se escribe con formato («$ 120.000»), y las ofertas complementarias no inventan accesorios.

### Añadido (2026-12-26, Centro de mando y equipo de agentes)
- **Centro de mando** (`/dashboard/command-center`): escribes lo que quieres vender y el coordinador propone un plan. Al pulsar «Empezar», los agentes investigan, escriben el guion del video, construyen oferta, páginas, anuncios y seguimiento, y revisan los requisitos. Al final hay una vista previa con «Aprobar y publicar» y «Solicitar ajustes».
- **Motor de flujos** (`workflows/engine.ts`, tarea `workflow.step`): pasos con dependencias, en paralelo cuando son independientes, con reintento, cancelación, revisiones y un tope de gasto por lanzamiento.
- Agentes `command-coordinator`, `launch-researcher` y `vsl-writer`. El precio nunca lo propone la IA: solo vale el que escribe la persona.
- **Imágenes y video con Replicate**: cada archivo lo confirma una persona viendo su precio; sin `REPLICATE_API_TOKEN` se simulan. Modelo y precio en Administración › Modelos de IA.
- JSON de campaña para Meta Ads, siempre en pausa y sin presupuesto.
- **Piloto automático**: clasifica prospectos y redacta mensajes cada hora, sin enviarlos.
- `npm run app` arranca la base de datos, la aplicación y los agentes. El proceso de trabajo ejecuta 3 tareas a la vez (`WORKER_CONCURRENCY`).

### Cambiado (2026-12-26)
- Menú de 8 opciones principales; el resto está en «Avanzado». El panel empieza con «¿Qué hacemos hoy?».
- El presupuesto mensual de IA cuenta también imágenes y videos.
- Copywriter v10: aplica los ajustes que pide la persona.

### Corregido (2026-12-26)
- La secuencia de seguimiento rechazaba plazos que la persona sí había escrito en la ficha del producto.
- better-auth 1.7.32 y dependencias transitivas. Quedan 4 avisos altos de la herramienta de Prisma, que exigen Prisma 8.

### Corregido (2026-12-26, validación de agentes con DeepSeek real)
- Una respuesta con formato inválido se reintenta una vez indicando al modelo qué campo falla; el error final también nombra el campo.
- Los rechazos de ofertas complementarias y seguimiento citan el fragmento que incumple.
- Instrucciones más precisas: estratega v3, secuencia de seguimiento v2 (orden exacto de los 5 mensajes) y ofertas complementarias v2 (porcentajes solo en `priceNote`).
- «negative space … for headline.» seguido de punto ya no se confunde con pedir texto en la imagen.
- El motivo de una estimación del copywriter se recorta a 200 caracteres en lugar de rechazar la página.

### Añadido (2026-12-24, router de modelos)
- **Administración › Modelos de IA**: modelo principal y respaldos por tipo de tarea, con el estado real de clave y tarifa. Ver `AI_PROVIDERS.md`, sección 0.
- Respaldo automático entre proveedores y corrección única de las salidas que incumplen las reglas.
- El estado de IA de Agentes y Administración refleja las rutas de la organización.
- Los prompts de imagen aceptan un `--ar` repetido tras «for headline»; pedir texto en la imagen se sigue rechazando.
- Migración aditiva `20261224120000_llm_router_workflows` (4 enums, 6 tablas y 3 columnas), aplicada en desarrollo. Las tablas de flujos y medios aún no se usan.
- Next.js 16.5.3 (corrige las vulnerabilidades de la 16.4.2).

### Añadido (2026-11-09, order bump, upsell y downsell)
- **Ofertas complementarias** (`ComplementaryOffer`): order bump, upsell y downsell ligados a la oferta principal, con precio en `Decimal(14,2)`, estado (borrador, pendiente, aprobada, archivada) y enlace de pago que solo pone una persona. El precio de la IA es una **propuesta** (`priceProposed`); páginas, texto copiable y publicación solo usan `approvedPrice`, que se fija al aprobar (`offer.approve`, riesgo 3; en modo dueño único lo resuelve el interruptor de ofertas).
- Reglas por código (`offers/complementary-rules.ts`): bump entre el 10 % y el 30 % del precio principal (aviso para una persona, regla dura para la IA), upsell mayor que el principal, downsell menor que el upsell y distinto (nunca el mismo producto rebajado), rechazo neutro («No, gracias») sin textos que avergüencen.
- **Agente `offer-complements`** y paso 9 «Ofertas complementarias» en «Crear embudo con IA»: una sola ejecución (peor caso 240,5 s) propone las 3 ofertas según el tipo de producto, el texto de la casilla del checkout y dos páginas cortas (`UPSELL` y `DOWNSELL`) que quedan en el embudo como venta → upsell → downsell → gracias. Se omite con productos de servicio y embudos sin página de venta. Los flujos de 8 pasos se leen con el paso omitido si ya terminaron.
- Ficha de la oferta: tarjeta «Ofertas complementarias» (`#complementarias`) con precio propuesto o aprobado, «Copiar texto del checkout» (solo aprobado), enlace de pago, aprobar o pedir aprobación, editar y archivar. Enlaces desde la ficha del producto y el resultado del flujo. Vista pública: «No, gracias» como enlace de texto y sin barra fija de compra en upsell y downsell.
- Migración aditiva `20261109160000_complementary_offers` (2 `CREATE TYPE`, 1 `CREATE TABLE`, 4 índices, 5 FK desde la tabla nueva y 3 `ALTER TYPE … ADD VALUE`); **pendiente de aplicar** en desarrollo. El cliente de Prisma ya está generado: hasta aplicarla, las pantallas que leen la tabla nueva fallan en el servidor de desarrollo.

### Corregido (2026-11-09, defectos de la fase 4, vuelta 1)
- «No, gracias» del upsell ya no vuelve a la misma página si el downsell no está publicado o está archivado: salta al siguiente paso publicado (gracias). Sin ningún paso posterior publicado, la página pública no muestra el enlace «siguiente». El paso siguiente público siempre es una página posterior y publicada (`publishedNextFunnelStep`), así que no hay bucles (D-1).
- El espacio libre para el titular de los prompts de imagen solo se descuenta si la cláusula termina ahí: «negative space for the headline SALE NOW 50 OFF» se rechaza y «negative space on the right third for headline» sigue aceptado (D-2).
- El simulado de producto físico propone la «Unidad sin accesorios» al 80 % del precio principal (144 000 con una oferta de 180 000), no por encima. El prompt del estratega lo indica; no es una regla dura nueva (D-3).

### Corregido (2026-11-09, defectos de la fase 3)
- La secuencia ya no repite «día 1 · día 1»: si el momento ya dice el día, no se añade (D-1).
- «Revisar la secuencia» abre la secuencia de ese flujo (`?secuencia=<id>`), no la última del producto; un id de otra organización o de otro producto da 404 (D-2).
- Los prompts de imagen rechazan también el texto pedido sin comillas («with the words», «text saying», «headline», «caption», «logo of»…); el espacio libre para el titular sigue permitido (D-3). Copywriter v9 con esa aclaración.
- Un producto con corchetes en el nombre («[DEMO] …») ya no hace fallar el paso «Redacción»: el nombre real no cuenta como marcador de plantilla (O-1).

### Añadido (2026-11-09, anuncio gancho y secuencia de seguimiento)
- **Anuncio gancho** en el paso «Campaña» de «Crear embudo con IA»: el asistente de campañas (v3) genera, en la misma llamada, 3 hooks (dolor, curiosidad o mecanismo, y resultado o identidad), el formato (imagen, carrusel o video corto), el texto principal, el titular, el CTA, el guion de 3 s en video y un prompt de imagen en inglés sin texto (4:5 feed, 9:16 historias). Se guarda en la campaña y se ve en `/campanas/[id]` con «Copiar texto» y «Copiar prompt». La app no lo publica.
- **Secuencia de seguimiento**: paso 8 «Seguimiento» y agente `followup-sequence`, con 5 mensajes en borrador (email o WhatsApp) según el tipo de producto y el pago contra entrega. Pantalla `/productos/[id]/seguimiento` con «Copiar» y enlace desde la ficha. **No se envía nada**: un envío futuro exigirá consentimiento, `followup.send` y el interruptor «enviar» (ver `SECURITY_MODEL.md`).
- **Pago contra entrega** (`Product.cashOnDelivery`): casilla en «Proveedor y envío» (solo físicos); los productos importados de Descubrir lo traen marcado. Los ya importados no se rellenan: márcalos en el formulario.
- Si una organización tiene una versión personalizada de las instrucciones del asistente de campañas, el paso «Campaña» falla con el mensaje del `check` hasta que active la v3 desde Agentes.
- Migración aditiva `20261109140000_ad_kit_followup_sequence` (2 `ADD COLUMN`, 1 `CREATE TABLE`, 2 índices y 4 FK); **pendiente de aplicar** en desarrollo.

### Corregido (2026-11-09, defectos bajos de la página de venta PAS)
- La prueba social de la IA usa siempre los marcadores fijos, aunque el modelo devuelva un texto entero entre corchetes (D1).
- Los avisos del diseñador se leen como prohibición: «No actives la prueba social ni la urgencia…», «No actives la imagen ni el video…», «No actives la garantía…» y «No actives los bonos…» (D2).

### Añadido (2026-11-09, página de venta PAS)
- **Plantilla «Venta PAS»** (`venta-pas`, recomendada y primera en «Nueva página»): 15 secciones con los 12 bloques del método Problema → Agitación → Solución con mecanismo único, con texto guía distinto para productos digitales y físicos. Pasa a ser la página de venta de los embudos `captacion-venta-gracias` y `producto-fisico-gracias`, y la que elige por defecto el diseñador (v7) para digitales y físicos. Las plantillas antiguas no cambian.
- **Cuatro tipos de sección** (`AGITATION`, `MECHANISM`, `SOCIAL_PROOF` y `URGENCY`) con render público (sin estrellas, contadores ni cuentas atrás), editor, etiquetas y ayudas. Migración aditiva `20261109120000_section_types_pas` (4 `ALTER TYPE … ADD VALUE`), aplicada en desarrollo.
- **Copywriter v8**: brief PAS (avatar, problema, agitación, mecanismo y gran promesa, visible en la ejecución del agente), español neutro latinoamericano y, por sección, una **imagen sugerida** con un prompt en inglés sin texto («Copiar prompt» en el editor; nunca llega a la página pública).
- Honestidad por código: la IA nunca escribe la prueba social (siempre marcadores) ni la urgencia (se desactiva con la nota «Activa esta sección solo si tienes una urgencia real…»); no se publican si llevan texto de un agente; solo una persona puede guardarlas. El copywriter y el revisor (v3) detectan promesas de curar o de ingresos.

### Corregido (2026-11-09, defectos bajos del modo dueño único)
- `requestApproval` solo bloquea la organización (`FOR UPDATE`) cuando el modo dueño único está activo; el contrato «llamar antes de insertar filas de la organización» queda documentado.
- La línea de estado de la tarjeta «Modo dueño único» ya no es una región viva (`role="status"`).
- La importación automática de Descubrir no importa nada con el modo dueño único apagado: queda en pausa con un aviso y se audita con `MODO_DESACTIVADO`.
- El registro de cambios indica que las migraciones `catalog_candidates` y `sole_owner_mode` ya están aplicadas.

### Añadido (2026-11-09, modo dueño único en toda la app)
- **Modo dueño único** (regla `sole-owner:v1`): con un solo miembro que puede aprobar y el modo activo, las solicitudes de aprobación se resuelven solas, en la misma transacción y en nombre del dueño (actor SYSTEM, nunca un agente), con auditoría `approval.approve` y `metadata.autoApproved`. Con 2 o más miembros, decide una persona aunque el ajuste siga marcado, y la interfaz lo explica.
- Interruptores en **Administración › Modo dueño único**: ofertas y borradores (activado), publicar páginas, enviar mensajes (solo con consentimiento registrado) y gastar (solo en COP, hasta un tope mensual con `Decimal`; sin tope no hay gasto automático). Reembolsos y condiciones nunca se aprueban solos. Envío y gasto quedan preparados, sin envío ni gasto real conectados.
- **Aprobaciones**: pestaña «Automáticas», insignia «Aprobado automáticamente» con la regla y el dueño, y estado vacío propio. **Cuenta** muestra el estado del modo y el tope. La barra lateral añade «· Dueño único» al rol cuando el modo se aplica.
- **Cambio de comportamiento por defecto (aceptado por el usuario, R-1):** tras la migración, las organizaciones existentes con un solo miembro empiezan con el modo activo y la aprobación automática de **ofertas** encendida. Publicar, enviar y gastar quedan apagados. Se puede desactivar en Administración.
- El lanzamiento automático de Descubrir ya no simula la decisión de una persona: aprueba la regla dentro de la solicitud y, si el modo o su interruptor está apagado, el flujo espera a una persona.
- Migración aditiva `20261108130000_sole_owner_mode` (6 columnas en `Organization`, 4 en `Approval`); aplicada en desarrollo (comprobado con `prisma migrate status` contra el puerto 5433 el 2026-11-09).

### Añadido (2026-11-08, Descubrir productos con Dropi)
- **Productos › Descubrir** (`/productos/descubrir`): candidatos del catálogo de Dropi (o de un catálogo simulado TEST) con filtros en la URL, puntuación de 0 a 100 y clasificación Ganador, Prometedor o Descartar. Los datos que faltan se muestran como «desconocido», nunca como 0.
- **Conexión con Dropi** por organización con el token de integración, cifrado con AES-256-GCM (`APP_ENCRYPTION_KEY`); solo se muestran sus 4 últimos caracteres. Solo lectura del catálogo. El cliente de Dropi está aislado en un archivo y su contrato está **sin verificar** hasta ejecutar `.local/dropi-sondeo.mts`.
- Tareas `dropi.catalog-sync` (programable cada semana) y `dropi.scout-candidates`, y el agente **buscador de productos** (`product-scout`). El margen (con supuestos de envío y devoluciones de la organización), el total y la clasificación los calcula el código.
- **Importar como producto**: crea un producto en borrador, físico y de dropshipping, auditado. Solo una persona; o, en **modo dueño único** (un solo miembro), la tarea de análisis importa los ganadores que cumplen las reglas y puede lanzar «Crear embudo con IA» (todo en borrador).
- `formatMoney(null)` devuelve «desconocido» en lugar de «$ 0». `ActionForm` admite `id` para enviarlo desde un botón de fuera.
- Migración aditiva `20261108120000_catalog_candidates` (3 enums y 3 tablas nuevas); aplicada en desarrollo (comprobado con `prisma migrate status` contra el puerto 5433 el 2026-11-09).

### Corregido (2026-11-08, Descubrir: primera revisión de QA)
- El motivo de un margen «desconocido» nombra el dato que falta (precio sugerido, costo del proveedor o el supuesto concreto) en lugar de culpar siempre a los supuestos.
- Los candidatos simulados ya no dicen que se importarán «con Dropi como proveedor».
- La URL del catálogo conserva la ruta de `DROPI_API_BASE_URL` (p. ej. `/api`).
- «Probar conexión» registra el estado `ERROR`, el último error y la auditoría también cuando falta la URL base o la clave de cifrado.
- El saneado de datos en bruto elimina también las claves personales en español (correo, celular, teléfono, WhatsApp, dirección, cédula, documento, cliente, contacto…), sin distinguir mayúsculas ni tildes.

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
