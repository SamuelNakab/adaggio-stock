# Adaggio — Control de stock

Sistema de control de stock por sabor para la heladería Adaggio: una app en la tablet del mostrador registra cada pedido (tamaño y sabores) y un panel web para el admin valida cargas, registra mermas y ajustes, configura y exporta reportes.

Este repo contiene el **backend** (API + tareas programadas) y el **panel** (`panel/`, React + Vite), que se compila en el deploy y lo sirve la misma API. La app de la tablet (`tablet/`) se suma en la próxima etapa.

## Stack

- Node 22 + Express 5 (JavaScript, ESM)
- PostgreSQL (única base de datos). Migraciones SQL en `migrations/`, se aplican solas al arrancar.
- Desplegado en Railway: un servicio que sirve la API y el panel, más un Postgres.
- Aviso diario de stock bajo como notificación al celular (web push desde el panel; las claves VAPID se generan solas y quedan en la base). WhatsApp por Twilio queda como opción.
- Panel adaptado al celular, instalable en la pantalla de inicio (manifest + service worker).
- Visualización: gráficos de kilos vendidos por gusto (ranking por categoría y comparación) y ventas en el tiempo (día/semana/mes/año, por categoría o por gusto), con tabla y descarga para Excel. También efecto vitrina, horarios y días, tamaños, servido extra y mermas, días de stock por balde y comparación con el período anterior. Endpoints `/api/admin/stats/*`.

## Cómo se calcula el stock

Todo se guarda en gramos, como movimientos en `stock_movements`. El stock de un sabor es la suma:

| Movimiento | Signo | Cuándo |
|---|---|---|
| `load` | + | Carga aprobada por el admin (cuenta desde la hora en que se cargó) |
| `sale` | − | Gramos del tamaño repartidos en partes iguales entre los sabores |
| `extra` | − | Servido extra del tamaño (1 kg +60, ½ +30, ¼ +20), repartido igual. Va a peso perdido |
| `tasting` | − | Degustación (30 g). Va a peso perdido |
| `waste` | − | Merma cargada desde el panel. Va a peso perdido |
| `adjust` | ± | Recuento desde el panel: deja el stock en el valor real. La diferencia va a peso perdido |

- **Colores:** amarillo debajo del 50 % y rojo debajo del 10 % del stock que quedó después de la última carga aprobada (editables por sabor). Stock negativo siempre es rojo; un sabor que nunca tuvo carga no se marca.
- **Día operativo:** las ventas hasta las 05:00 (hora de Argentina) cuentan para el día anterior.
- **Anular:** la tablet solo puede anular su último pedido (dentro de las 24 h). El panel puede anular cualquiera.
- **Vitrina:** 12 basquetas (6 × 2) con texto libre, que se vinculan a un sabor si el nombre coincide (sin importar mayúsculas ni tildes). Cada cambio queda en `display_log`. Cada fila de venta (`order_flavors`) guarda `in_display` (si el sabor estaba en la vitrina) y `display_flavors` (las 12 basquetas en ese momento), tomando la vitrina a la hora real del pedido.

## Variables de entorno

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Postgres (Railway la inyecta) |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Usuario y contraseña del panel. También se cambian desde el panel (Configuración); vale el último cambio, sea en el panel o en Railway |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Acceso al panel. La contraseña se puede cambiar después desde el panel |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | Envío de WhatsApp. Sin ellas el aviso no se manda |
| `BACKUP_BUCKET`, `BACKUP_ENDPOINT`, `BACKUP_REGION`, `BACKUP_ACCESS_KEY_ID`, `BACKUP_SECRET_ACCESS_KEY`, `BACKUP_PATH_STYLE` | Bucket S3 de Railway para la copia de seguridad diaria (05:30, se guardan las últimas 60). Restaurar: `DATABASE_URL=... node scripts/restore-backup.js archivo.json.gz` (borra los datos actuales) |
| `TWILIO_CONTENT_SID` | Plantilla aprobada (`{{1}}` fecha y hora, `{{2}}` lista de sabores en una línea). Sin ella se manda texto libre, que WhatsApp solo acepta dentro de las 24 h de un mensaje del destinatario |
| `NODE_ENV=production` | Cookies seguras |
| `CORS_ORIGINS` | Opcional: orígenes extra para la API de la tablet |

## API

Tablet (`Authorization: Bearer <token>`, se obtiene vinculando con un código de 6 dígitos que genera el panel):

- `POST /api/tablet/pair` `{code, name}`
- `GET /api/tablet/catalog` — tamaños y sabores con color
- `POST /api/tablet/orders` `{id (uuid), size, flavors[], occurred_at?}` — idempotente
- `POST /api/tablet/orders/batch` `{orders[]}` — cola sin conexión
- `GET /api/tablet/orders/last`, `POST /api/tablet/orders/:id/void`
- `POST /api/tablet/stock-loads` `{id, flavor_id, kg}`, `GET /api/tablet/stock-loads/pending`
- `POST /api/tablet/verify-admin` `{password}` — para salir del modo kiosco

Panel (cookie de sesión): `/api/admin/login`, `logout`, `me`, `password`, `stock`, `stock-loads` (+ `approve` / `reject`), `waste`, `adjustments`, `movements`, `orders` (+ `void`), `display` (vitrina: `GET`, `PUT /display/:slot`, `PUT /display`), `flavors`, `sizes`, `settings`, `whatsapp/test`, `devices` (+ `pairing-code`), `reports` y `reports.xlsx?mode=7d|30d|since_load|range&from=dd/mm/aaaa&to=dd/mm/aaaa`.

`GET /health` — estado y versión.

## Desarrollo

```bash
npm install
npm run build                                       # compila el panel en panel/dist
DATABASE_URL=postgres://... npm start               # API + panel en :3000
npm run dev:panel                                   # panel con recarga en :5173 (usa la API de :3000)
DATABASE_URL=postgres://.../adaggio_test npm test   # borra y recrea la base de test
```

## App de la tablet (`tablet/`)

- React + Vite empaquetado con Capacitor 9 como APK de Android (`com.adaggio.stock`). Los archivos van dentro del APK: no se carga desde la web.
- Se vincula con el código de 6 dígitos del panel (Configuración → Tablets). Guarda el token y una cola de pedidos y cargas para cuando no hay internet.
- Menú del administrador: mantener apretado el logo 3 segundos y poner la contraseña del panel.
- Modo kiosco: sin Device Owner usa "fijar app" de Android; con Device Owner (`adb shell dpm set-device-owner com.adaggio.stock/.AdminReceiver`) queda como única app, arranca sola y sin pantalla de bloqueo.
- Compilar y publicar: `scripts/build-apk.sh` (Node 24, JDK 21, Android SDK y el keystore de firma, que no está en el repo). El APK queda en `downloads/` y el servidor lo sirve en `/app`; la versión en `/api/tablet/app-version`.
- Para cada versión nueva subir `versionCode` y `versionName` en `tablet/android/app/build.gradle`.
