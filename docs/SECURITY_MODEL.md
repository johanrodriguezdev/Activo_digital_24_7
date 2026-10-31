# Modelo de seguridad

> Estado a 2026-10-24. La aplicación **no está lista para producción**: los pendientes están en la sección 9 y en [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md).

## 1. Autenticación
- Better Auth con email y contraseña:
  - Las contraseñas se guardan con hash (scrypt, de Better Auth); nunca en texto plano.
  - La contraseña debe tener al menos 10 caracteres.
- Sesiones en la base de datos, con cookie `httpOnly`, `SameSite=Lax` y `Secure` en producción.
- Límite de solicitudes en los endpoints de autenticación: 60 por minuto, de Better Auth. `trustedOrigins` sale de `BETTER_AUTH_URL`.

## 2. Autorización y aislamiento
- Toda página y acción privada obtiene el `TenantContext` en el servidor (`requireTenant()`); sin sesión, redirige a `/login`.
  - La cookie de organización activa solo se acepta si la persona es miembro de esa organización.
- Roles por organización. Matriz en `src/server/permissions.ts`, comprobada en cada servicio con `assertCan`:

  | Rol | Permisos |
  |---|---|
  | OWNER | Todo. |
  | ADMIN | Todo menos gestionar miembros. |
  | MEMBER | Leer y escribir datos, registrar datos financieros y ejecutar agentes. |
  | VIEWER | Solo lectura. |
  | Agente (actor `AGENT`) | Solo leer y escribir datos. |

- Algunas acciones solo puede hacerlas una persona, nunca un agente ni el sistema:
  - aprobar;
  - registrar consentimientos;
  - cambiar la configuración y las tarifas de IA;
  - gestionar miembros.
- Aislamiento entre organizaciones:
  - Todas las consultas filtran por `organizationId`, y las búsquedas por id usan `findFirst({ where: { id, organizationId } })`.
  - Las pruebas de cada módulo (`tests/*.test.ts`) comprueban que una organización no lee ni modifica datos de otra.
  - El cursor de paginación de la auditoría solo se acepta si pertenece a la organización.
- Concurrencia: los cambios sensibles bloquean filas (`SELECT … FOR UPDATE`). Así:
  - no se puede quitar ni degradar al **último propietario**;
  - los pagos no superan lo facturado, ni las devoluciones lo cobrado.

## 3. Niveles de riesgo

| Nivel | Ejemplos | Regla |
|---|---|---|
| 1 | Resumir, redactar borradores, clasificar, calcular | Automático, dentro de los límites de coste y permisos. |
| 2 | Actualizar registros, cambiar tarifas o configuración, publicar contenido aprobado | Requiere permiso, validación y registro de auditoría. |
| 3 | Gastar en anuncios, cambiar precios publicados, reembolsos, condiciones comerciales | Requiere aprobación explícita (`Approval`) de OWNER o ADMIN. Los agentes nunca aprueban. |

- **Publicidad**: el presupuesto de campaña es solo informativo. La aplicación no tiene ninguna integración que gaste dinero.
- **Contenido simulado**: las variantes de campaña con texto simulado no se pueden aprobar, y las páginas con secciones simuladas no se pueden publicar, hasta que una persona las edite.
- **Publicación**: si la organización lo exige (`requireApprovalToPublish`), publicar requiere una aprobación previa.

## 4. Entradas y salidas
- Todas las entradas se validan con Zod en el servidor, también en los servicios y no solo en el formulario.
- SQL:
  - Prisma usa consultas parametrizadas.
  - El SQL manual usa plantillas `$queryRaw` y `$executeRaw`, nunca concatenación.
- XSS:
  - React escapa el contenido.
  - No se usa `dangerouslySetInnerHTML`.
  - El texto de usuarios y de la IA se muestra como texto plano, también en la página pública.
  - Los enlaces externos se abren con `rel="noopener noreferrer nofollow"`, y las URL de fuentes y tarifas deben ser `http(s)` (las tarifas, `https`).
- CSRF: las Server Actions de Next.js comprueban el origen, y Better Auth valida el origen en sus endpoints.
- Errores:
  - Los inesperados se registran en el servidor con un identificador; la persona solo ve un mensaje genérico con ese identificador.
  - En la cola de tareas solo se guarda el mensaje de los errores de negocio. De los demás se guarda solo el tipo, para no filtrar datos internos.

## 4 bis. Páginas públicas y formularios de captación
- **Sin sesión**: `/p/` es pública (en `src/proxy.ts`). Solo se sirven páginas publicadas que siguen cumpliendo las reglas de publicación. Si dejan de cumplirlas, la respuesta es 404 hasta que alguien las revise.
- **Formulario**:
  - El consentimiento es explícito: la casilla nunca viene marcada y enlaza a la política de privacidad de la organización. Sin esa URL (`https`), no se puede publicar un formulario.
  - El consentimiento de marketing es opcional y aparte.
  - El email **no se verifica** (no hay doble confirmación todavía), y así consta en el origen del consentimiento.
- **Suplantación**: un contacto existente nunca se modifica ni recibe consentimientos desde el formulario, porque cualquiera puede escribir un email ajeno. En su lugar se crea una tarea para que una persona lo verifique. La respuesta es la misma tanto si el contacto existía como si no.
- **Abuso**:
  - un campo trampa para robots, que responde con éxito sin guardar nada;
  - un límite de 5 envíos por IP y página cada 10 minutos, y de 3 por email cada hora;
  - un límite de 30 eventos de analítica por IP, tipo y página cada 10 minutos.

  Los contadores (`RateLimitBucket`) son atómicos y guardan solo un HMAC de la IP o del email.
- **IP del cliente**: se toma la primera de `x-forwarded-for` (o de `x-real-ip`). En producción, el proxy de confianza debe sobrescribir esa cabecera; si no lo hace, un atacante puede rotarla para saltarse el límite por IP. El límite por email sigue aplicándose.
- **Enlace de pago del asistente de lanzamiento**: solo se acepta `https` sin espacios, y solo se aplica a los botones de compra de las páginas de venta. La IA nunca escribe ni cambia enlaces.
- **Publicación en bloque**: «Solicitar publicación de las páginas listas» usa la misma regla y la misma aprobación que una página suelta. Nunca se salta la aprobación.
- **Enlaces**: los botones pasan por `/p/<org>/<página>/ir/<sección>`, que redirige al enlace guardado en la sección (o al siguiente paso del embudo). El destino nunca sale de la URL, así que no hay redirección abierta.
- **Medios**: las imágenes solo se cargan por `https`. Los videos solo se insertan desde YouTube (dominio sin cookies) y Vimeo, y se reconstruye la URL de inserción a partir del identificador.
- **Analítica**: no hay cookies de seguimiento. No se cuentan los robots ni al equipo con sesión. El modo `?prueba=1` marca los datos como TEST, que se muestran aparte.
- **Agentes**: no publican ni envían nada. El formulario crea un prospecto y una tarea; nadie recibe mensajes automáticos.

## 4 ter. Cabeceras HTTP
Se definen en `next.config.ts` para todas las rutas:
- `Content-Security-Policy`:
  - scripts y conexiones solo del propio origen;
  - imágenes `https` de cualquier dominio, para las páginas públicas;
  - iframes solo de `youtube-nocookie.com` y `player.vimeo.com`;
  - `form-action 'self'`, `frame-ancestors 'none'`, `object-src 'none'`;
  - `upgrade-insecure-requests`, solo fuera de desarrollo.
- `Strict-Transport-Security`, solo fuera de desarrollo. Requiere servir por https.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` y una `Permissions-Policy` restrictiva.

## 4 quater. Archivos, imágenes de producto y exportaciones
- **Subida** (`POST /api/productos/<id>/imagenes`): es un Route Handler y no una Server Action, para no subir el límite de cuerpo de todas las acciones. Next no protege estas rutas contra CSRF, así que las guardas de `src/server/http.ts` se aplican antes de leer el cuerpo y en este orden:
  1. mismo origen: `Origin` obligatorio e igual al host, `Sec-Fetch-Site: same-origin` si el navegador la envía, y la cabecera propia `X-Aros-Upload: 1`, que obliga a un preflight CORS desde otro origen;
  2. tamaño declarado (`Content-Length`) de 5 MB más 64 KB como máximo y solo `multipart/form-data` (411, 413 y 415);
  3. sesión (401) y límite de 60 subidas por persona y hora (429);
  4. el servicio comprueba el permiso `data:write`, que el producto sea de la organización y el máximo de 10 imágenes por producto, con bloqueo de fila.
- **Validación del archivo**: el tipo se detecta por la firma del contenido (JPEG, PNG y WebP), no por la extensión ni por el tipo que declara el navegador. SVG, HTML, GIF y PDF se rechazan aunque se renombren. El archivo se guarda con un nombre generado por el servidor; el nombre original solo se muestra saneado. La auditoría no guarda el contenido.
- **Almacenamiento** (`src/server/integrations/storage/local.ts`): las claves las genera el servidor y se validan con una expresión estricta; se rechazan rutas absolutas y recorridos (`..`), y nunca se sobrescribe un archivo.
- **Entrega** (`GET /api/archivos/<id>`): solo a miembros de la organización dueña; cualquier fallo responde 404 sin detalles. Cabeceras: tipo de la lista blanca, `nosniff`, `Content-Security-Policy: default-src 'none'; img-src 'self'; sandbox`, `Cross-Origin-Resource-Policy: same-origin` y caché privada.
- **Imágenes en páginas publicadas** (`GET /p/<org>/<página>/imagen/<id>`): sin sesión, pero solo si la página está publicada y se puede mostrar, la imagen es del producto de la página y una sección activa la referencia (`producto:<id>`). Cualquier otro caso es 404, así que no permite recorrer las imágenes privadas. Las cabeceras son las mismas que en `/api/archivos`, con caché pública de 5 minutos.
- **Imágenes por URL**: solo `https` sin credenciales. El servidor **no las descarga** (no hay SSRF): el navegador las carga directamente. Nunca se sirven por `/api/archivos`.
- **Enlaces al proveedor y web del proveedor**: solo `http(s)` sin credenciales; se abren con `rel="noopener noreferrer nofollow"`. La auditoría guarda solo el dominio.
- **Duplicar un producto**: copia los datos y las imágenes externas, pero no las subidas (no se comparten archivos entre productos). La copia queda en borrador.
- **Exportación CSV** (`GET /productos/exportar`): requiere sesión y el permiso de lectura, filtra por organización y queda en la auditoría (`product.export`, con el número de filas y los filtros). Las celdas de **texto** que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno de carro llevan delante un apóstrofo para que la hoja de cálculo no las ejecute como fórmula; los números, también los negativos, se exportan como números. Respuesta con `Cache-Control: no-store` y `nosniff`; máximo 5000 filas.

## 5. Secretos
- Las variables de entorno están en `.env`, ignorado por Git. `.env.example` no contiene secretos.
- Las claves de IA:
  - se leen solo en el servidor;
  - nunca se guardan en la base de datos;
  - nunca se envían al navegador ni a los modelos.
- Administración → Integraciones indica si cada variable está definida, nunca su valor. Hay una prueba que lo comprueba.
- Los registros (`AgentRun`, `AuditLog`, `Job`) no guardan cabeceras ni claves.

## 6. Agentes de IA
- No ejecutan código, no acceden libremente a la red ni a secretos, y no llaman a herramientas.
  - Cada agente recibe una entrada tipada y devuelve una salida validada con Zod. Es el servicio quien decide qué hacer con ella.
- El coordinador sigue flujos fijos, con un número máximo de pasos y sin recursión.
- Límites: tokens, coste por ejecución, presupuesto mensual, ejecuciones por persona y hora, tiempo máximo y reintentos.
- El contenido externo (fuentes, mensajes de prospectos) se pasa delimitado y marcado como datos no confiables.
  - Las reglas de seguridad se añaden siempre en el ejecutor y no se pueden editar desde las instrucciones versionadas.
- Reglas de negocio sobre las salidas: se rechazan los testimonios, resultados, descuentos, certificaciones o garantías inventados.
- La cola solo ejecuta tipos de trabajo registrados en `jobs/registry.ts`, cada uno con su esquema. No hay ejecución de código arbitrario.

## 7. Datos personales
- Se registra el origen del contacto y sus consentimientos: finalidad, canal, fecha y quién lo anotó.
- No hay extracción masiva de datos, ni envíos: hoy la aplicación no envía mensajes.
- Los contactos duplicados se pueden fusionar.
- **Pendiente**: borrar un contacto a petición del titular (derecho de supresión). Hoy no hay una acción para hacerlo.
- **Conservación actual**: la limpieza diaria del worker solo borra:
  - las sesiones y verificaciones caducadas;
  - los trabajos terminados hace más de 30 días.

  La auditoría y las ejecuciones de agentes **no caducan todavía**. Hay que definir una política de conservación antes de producción.

## 8. Auditoría
- Cada escritura relevante se audita dentro de la misma transacción, con actor (persona, agente o sistema), acción, entidad, riesgo y metadatos sin secretos.
- Se consulta en Administración → Auditoría, con permiso `audit:read`.

## 9. Pendiente antes de producción
- Revisar la CSP en producción. Hoy permite `'unsafe-inline'` en scripts, porque Next.js necesita scripts en línea sin nonces. Pasar a nonces exige renderizado dinámico en todas las páginas (ya lo es por ADR-008).
- Límite de solicitudes en las Server Actions autenticadas. La página pública y el formulario ya lo tienen.
- Confirmación del email (doble opt-in) en los formularios de captación.
- Configurar el proxy de confianza para `x-forwarded-for`.
- Verificación de email y recuperación de contraseña.
- RLS de PostgreSQL como segunda barrera.
- Derecho de supresión y política de conservación.
- Revisión de seguridad final (etapa 6).
