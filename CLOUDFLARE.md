# TikZone en Cloudflare (web + cuentas + VIP, 24/7)

La web (`web/`) y la API (`nube/api.js`) van juntas en **Cloudflare Pages**, que es gratis y permite uso comercial.
Las cuentas se guardan en **D1**, la base de datos gratis de Cloudflare.

Qué hace:
- **Crear cuenta** con correo y contraseña. Llega un código de 6 dígitos al correo, que se envía con **Resend**.
- **Continuar con Google**, en la web y en la app.
- **Olvidé mi contraseña**: llega un código al correo.
- **VIP mensual con PayPal** (el precio está solo en `PRICE`, al principio de `api.js`; hoy 5 USD/mes). Se activa solo al pagar y se corta solo si la persona deja de pagar, gracias a los webhooks.
- **La app** entra con la cuenta y solo deja pasar si el VIP está activo. La licencia dura 3 días y se renueva sola.
- El **panel de admin** (`admin.html`) sigue sirviendo para regalar VIP con códigos.

## Repositorio que lee Cloudflare: `jojue18/tikzone`

```
web/                     ← la web (copia de web/ del proyecto)
functions/api/[[ruta]].js ← copia de nube/functions/api/[[ruta]].js
api.js                   ← copia de nube/api.js
(raíz)                   ← la web antigua de GitHub Pages; sigue funcionando para la app 1.0.1
```

## Puesta en marcha (una sola vez)

Los pasos 1 a 5 los hace el dueño, porque son cuentas y claves.

1. **Cloudflare** (dash.cloudflare.com):
   - Workers & Pages → Create → Pages → Connect to Git → `jojue18/tikzone`.
   - Framework: *None*. Build command: vacío. **Build output directory: `web`**.
   - Storage & Databases → D1 → Create → nombre `tikzone`.
   - Tu proyecto de Pages → Settings → Bindings → Add → **D1 database**. Variable name: **`DB`**. Base de datos: `tikzone`.
2. **Llave de licencias**: en Settings → Variables and Secrets → Add → tipo **Secret**.
   - Nombre: `LICENSE_PRIVATE_KEY`.
   - Valor: el contenido completo de `claves-privadas/licencias.pem` (ábrelo con el Bloc de notas y copia todo).
3. **Correo (Resend, resend.com)**:
   - Domains → añade tu dominio y copia sus registros DNS en Cloudflare.
   - API Keys → crea una.
   - En Cloudflare añade el secret `RESEND_API_KEY` y la variable `MAIL_FROM`, por ejemplo `TikZone <no-responder@tu-dominio.com>`.
4. **Google** (console.cloud.google.com):
   - Crea un proyecto.
   - Pantalla de consentimiento de OAuth: tipo Externo, nombre TikZone y tu correo de soporte.
   - Credenciales → Crear → **ID de cliente de OAuth** → *Aplicación web*.
   - URI de redireccionamiento autorizado: `https://TU-WEB/api/google/vuelta`.
   - En Cloudflare: variable `GOOGLE_CLIENT_ID` y secret `GOOGLE_CLIENT_SECRET`.
5. **PayPal** (developer.paypal.com, con una cuenta **Business**):
   - Apps & Credentials → Create App. Primero en **Sandbox**.
   - Crea el plan en PowerShell, con tus credenciales:
     `$env:PAYPAL_CLIENT_ID='...'; $env:PAYPAL_SECRET='...'; $env:PAYPAL_ENV='sandbox'; npm.cmd run paypal:plan`
     Esto imprime el `P-...`.
   - Webhooks → Add:
     - URL `https://TU-WEB/api/paypal/webhook`.
     - Eventos `BILLING.SUBSCRIPTION.ACTIVATED`, `.CANCELLED`, `.SUSPENDED`, `.EXPIRED`, `.UPDATED` y `PAYMENT.SALE.COMPLETED`.
   - En Cloudflare:
     - variables `PAYPAL_ENV` (`sandbox`, y más tarde `live`), `PAYPAL_CLIENT_ID` y `PAYPAL_PLAN_ID`;
     - secrets `PAYPAL_SECRET` y `PAYPAL_WEBHOOK_ID`.
6. Variable `PUBLIC_URL` = la dirección de la web, por ejemplo `https://tikzone.pages.dev` o tu dominio.
7. Deployments → **Retry deployment**, para que lea las variables nuevas.
8. Comprobación: `https://TU-WEB/api/salud` debe responder `{"ok":true,"paypal":true,"google":true,"correo":true,...}`.
9. **App**: en `electron/app.json` poner `"api"` y `"website"` con la dirección de la web y publicar una versión nueva.

Cuando todo funcione en Sandbox, repite el paso 5 en **Live** (credenciales Live, `npm.cmd run paypal:plan` con `PAYPAL_ENV=live` y un webhook nuevo) y cambia las variables.

## Obligar a actualizar la app (versión mínima)

La app manda su versión en cada llamada desde la 1.0.13 (cabecera `x-tikzone-version`). Para que las versiones viejas
no puedan entrar, renovar la licencia ni usar las voces hasta actualizarse:

1. Publica primero la versión que manda la cabecera y espera a que la mayoría se haya actualizado sola.
2. En Cloudflare añade la variable `MIN_APP_VERSION` (por ejemplo `1.0.13`) y haz **Retry deployment**.

Las apps más viejas reciben «Tu TikZone es una versión antigua…» al entrar (y al renovar, como mucho 3 días
después). La web y el panel no cambian. Para quitarlo, borra la variable. Nunca pongas una versión que aún
no esté publicada: nadie podría entrar.

## En tu PC

- `npm.cmd run prueba:nube`: prueba completa sin internet, con una llave de usar y tirar y con PayPal, Google y Resend falsos.
- `npm.cmd run nube`: la web y la API en http://localhost:8788, con la llave de `claves-privadas/`.
  - Los correos no se envían: el código sale en pantalla.
  - Los datos se guardan en `server/datos/nube-local.sqlite`.

## Seguridad

- Las contraseñas se guardan con PBKDF2-SHA256 (100.000 vueltas) y sal propia.
- Los códigos del correo se guardan como hash, caducan en 15 minutos y se bloquean tras 5 fallos.
- Hay límite de intentos por IP y de correos por dirección.
- El servidor no se fía de la web con PayPal: comprueba cada suscripción con PayPal usando su secreto, y la firma de cada webhook.
- Google: el `state` va firmado y lleva una cookie del mismo navegador, para que nadie te meta en su cuenta. En la app se usa un `sid` aleatorio que solo conoce la app, y el enlace sirve una sola vez.
- Si la llave del servidor no es la pareja de la de la app, la API se niega a firmar (503).
