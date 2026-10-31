---
name: flujo-agentes
description: Ejecuta un requerimiento de principio a fin con la cadena de agentes del proyecto - analista SDD, arquitecto, diseñador UX, desarrollador y QA - pasando el trabajo de uno a otro mediante documentos en docs/specs/. Úsalo cuando el usuario pida un cambio con «/flujo-agentes <requerimiento>» o pida pasar un requerimiento por los agentes.
---

# Flujo de agentes: requerimiento → arquitectura → UX → desarrollo → QA

Tú (la sesión principal) eres el coordinador. Los subagentes no pueden invocarse entre sí, así que los lanzas tú, uno detrás de otro, y cada uno deja su resultado en un archivo que lee el siguiente.

## Preparación
1. Toma el requerimiento de los argumentos. Si viene vacío, pídeselo al usuario.
2. Crea la carpeta `docs/specs/<AAAA-MM-DD>-<slug-corto>/` (fecha de hoy).
3. Comprueba que la app responde en http://localhost:3000 (los agentes de UX y QA hacen capturas). Si no responde, arranca `npm run dev` en segundo plano.

## Cadena (en orden, sin saltarse pasos)

| Paso | Agente (`subagent_type`) | Lee | Escribe |
|---|---|---|---|
| 1 | `analista-sdd` | requerimiento | `01-especificacion.md` |
| 2 | `arquitecto` | 01 | `02-arquitectura.md` |
| 3 | `disenador-ux` | 01, 02 | `03-diseno-ux.md` |
| 4 | `desarrollador` | 01, 02, 03 (y 05 si hay fallos) | código + `04-implementacion.md` |
| 5 | `qa-tester` | 01, 03, 04 | `05-qa.md` |

Si un tipo de agente no aparece (los agentes de `.claude/agents/` se cargan al iniciar la sesión), usa `general-purpose` y empieza el prompt con: «Tu rol y tus reglas están en `.claude/agents/<nombre>.md`: léelo primero y síguelo al pie de la letra».

En cada llamada indica en el prompt: la ruta de la carpeta, el requerimiento literal y qué archivos debe leer. Ejecuta cada agente en primer plano (`run_in_background: false`), porque el siguiente depende de su resultado.

Entre pasos, lee el archivo producido y comprueba que existe y tiene las secciones pedidas. Si falta o está vacío, relanza ese agente una vez explicando qué falta.

## Bucle de corrección
- Si QA devuelve RECHAZADO, vuelve al paso 4 indicando al desarrollador que lea `05-qa.md`, y después repite el paso 5.
- Como máximo 2 vueltas de corrección. Si sigue rechazado, detente e informa al usuario de los defectos abiertos.

## Paradas obligatorias
Detente y pregunta al usuario antes de continuar si algún agente propone o necesita:
- una migración de base de datos irreversible o un cambio destructivo de datos;
- desactivar reglas de seguridad o pruebas;
- leer secretos, gastar dinero, publicar o enviar mensajes.

## Cierre
Informa al usuario en español, de forma breve:
- veredicto de QA y comprobaciones (con números reales, sin inventar);
- qué cambió visible o funcionalmente;
- ruta de la carpeta de la especificación;
- defectos o mejoras pendientes para la siguiente iteración.

No hagas commits salvo que el usuario lo pida. No afirmes que la app está lista para producción.
