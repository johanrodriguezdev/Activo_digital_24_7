# Instalación local

Guía paso a paso para ejecutar AI Revenue OS en tu equipo. No hace falta Docker ni ningún servicio de pago.

## 1. Requisitos

| Herramienta | Versión | Cómo comprobarlo |
|---|---|---|
| Node.js | 24 o superior | `node -v` |
| npm | 11 o superior | `npm -v` |
| Binarios de PostgreSQL | 17 o superior | En Windows se detectan solos en `C:\Program Files\PostgreSQL\<versión>\bin`. En otro caso, define `PG_BIN` en `.env`. |

El proyecto **no usa** el servicio de PostgreSQL que ya tengas en marcha (puerto 5432). Crea un clúster propio en `.local/pgdata`, que escucha en el puerto **5433**. Si prefieres usar otro servidor, cambia `DATABASE_URL` y `DATABASE_URL_TEST` en `.env`.

## 2. Primera instalación

```bash
npm install
npm run setup
```

`npm run setup` hace cuatro cosas:

1. Crea `.env` a partir de `.env.example`, con una contraseña de base de datos y un secreto de sesión aleatorios. Si `.env` ya existe, no lo toca.
2. Inicializa el clúster de PostgreSQL del proyecto y crea las bases de datos de desarrollo y de pruebas (`db:init`).
3. Aplica las migraciones (`db:migrate`).
4. Ejecuta la carga de datos, que sin `SEED_DEMO_ORG` no hace nada (`db:seed`).

`.env` está ignorado por Git. No lo compartas ni lo subas a ningún sitio.

## 3. Uso diario

```bash
npm run db:start   # si reiniciaste el equipo
npm run dev        # http://localhost:3000
npm run worker     # en otra terminal, para las tareas automáticas
```

1. Abre `http://localhost:3000/registro` y crea tu cuenta. Se crea automáticamente tu organización y tú quedas como propietario.
2. Opcional: carga datos de demostración. El slug de tu organización aparece en la URL pública de tus páginas de venta y en la base de datos.

   ```bash
   SEED_DEMO_ORG=<slug> npm run db:seed
   ```

   En PowerShell: `$env:SEED_DEMO_ORG="<slug>"; npm run db:seed`. Los datos se marcan como DEMO, se muestran separados de los reales y la carga no se repite si ya existen.
3. Para detener la base de datos: `npm run db:stop`.

## 4. Inteligencia artificial

Sin configuración, la aplicación usa el **proveedor simulado**: gratuito y sin conexión, con respuestas marcadas como simuladas. Para usar un modelo real, consulta [AI_PROVIDERS.md](AI_PROVIDERS.md). Para los proveedores de pago, además, registra la tarifa del modelo en **Administración → Tarifas de IA**.

## 5. Problemas frecuentes

| Síntoma | Solución |
|---|---|
| «No se encontraron los binarios de PostgreSQL» | Define `PG_BIN` en `.env` con la carpeta `bin` de tu instalación. |
| El puerto 5433 está ocupado | Cambia el puerto en `DATABASE_URL` y `DATABASE_URL_TEST`, y ejecuta `npm run db:init` de nuevo. |
| Las tareas se quedan «Pendiente» | El proceso de trabajo no está en marcha: ejecuta `npm run worker`. |
| «Falta la tarifa del modelo» en Agentes | Registra la tarifa en Administración → Tarifas de IA, o vuelve a `AI_DEFAULT_PROVIDER=mock`. |
| El servidor muestra código antiguo tras un cambio | Detén `npm run dev` (también el proceso `node` hijo, si queda vivo) y vuelve a arrancarlo. |
