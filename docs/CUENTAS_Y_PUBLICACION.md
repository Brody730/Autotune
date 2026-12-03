# Cuentas, donaciones y publicación en todas las plataformas

## 1. Activar las cuentas (Supabase) — 10 minutos

1. Crea una cuenta en <https://supabase.com> → **New project** (plan gratis: 50 000 usuarios activos/mes).
2. **SQL Editor → New query**: pega el contenido de [`supabase/schema.sql`](../supabase/schema.sql) y pulsa **Run**.
   Crea las tablas `profiles`, `songs`, `sessions` con seguridad por usuario (cada quien solo ve lo suyo).
3. **Project Settings → API**: copia **Project URL** y la clave **anon public**.
4. En la carpeta del proyecto, copia `.env.example` como `.env.local` y pega:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   VITE_DONATE_URL=https://paypal.me/tu-usuario
   ```
   La clave *anon* es pública por diseño (va dentro de la app); la protección la da el `schema.sql`. **Nunca** pongas la `service_role` key.
5. **Authentication → URL Configuration**: en *Site URL* y *Redirect URLs* agrega `http://localhost:5174` y, al publicar, tu dominio.
6. (Opcional) **Authentication → Providers → Google**: actívalo con un *OAuth Client* de Google Cloud Console. Sin esto, funciona el inicio de sesión por correo. En la app de escritorio no se muestra Google (abriría la web): ahí se entra con el código del correo.
7. **Correos en español con código** (obligatorio para la app de escritorio): ver «Plantillas de correo» abajo.
8. Reinicia `npm run dev`.

### Plantillas de correo (Authentication → Emails → Templates)

La app pide un correo con `signInWithOtp`. En la web sirve el enlace; en la **app de escritorio** el enlace abre el
navegador (no la app), así que se entra con el **código** (`verifyOtp`, tipo `email`). Para eso las plantillas tienen
que incluir `{{ .Token }}`. Hay que cambiar **dos**: *Magic Link* (cuentas que ya existen) y *Confirm signup* (la
primera vez de cada correo).

**Magic Link** · Asunto: `Tu código para entrar: {{ .Token }}`

```html
<h2>Live Stage Assistant</h2>
<p>Hola, este es tu código para entrar:</p>
<p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:16px 0">{{ .Token }}</p>
<p>Escríbelo en la app. Vence en 1 hora.</p>
<p>¿Estás en el navegador? También puedes <a href="{{ .ConfirmationURL }}">entrar con este enlace</a>.</p>
<p style="color:#888;font-size:12px">Si tú no lo pediste, ignora este correo.</p>
```

**Confirm signup** · Asunto: `Bienvenido: tu código es {{ .Token }}`: el mismo HTML, cambiando la primera línea por
`<p>¡Bienvenido! Este es tu código para crear tu cuenta:</p>`.

### Correos que llegan a Spam

Con el SMTP de Gmail (`smtp.gmail.com`, contraseña de aplicación) los primeros correos suelen caer en Spam: la cuenta
es nueva y el correo trae enlaces a `supabase.co`. Ayuda:
- Asunto y texto en español, con el código visible (las plantillas de arriba), y nombre del remitente «Live Stage Assistant».
- Marcar «No es spam» en los primeros correos (Gmail aprende).
- La app avisa «¿No llega? Revisa Spam o Promociones».
- Lo definitivo: un **dominio propio** con SPF/DKIM (por ejemplo con Brevo o Resend, que tienen plan gratis) y usarlo
  como remitente en *Authentication → SMTP Settings*.
- *Rate Limits → Emails per hour*: subirlo a 50 (Gmail permite ~500 al día).

Sin estos pasos la app funciona igual en **modo local** (todo en el dispositivo, sin cuenta).

### Comentarios de la gente (💬 Enviar comentarios)

Pega [`supabase/feedback.sql`](../supabase/feedback.sql) en **SQL Editor → Run** (una sola vez). Crea la tabla `feedback`:
cualquiera puede enviar (con o sin cuenta) y nadie puede leer desde la app. Los comentarios se ven en
**Table Editor → feedback** (tipo, mensaje, contacto, sección, web/escritorio); la columna `done` es para marcar los
atendidos. Sin la tabla (o sin internet) la app ofrece mandarlo por correo a `livestageassistant.app@gmail.com`.

### Donaciones en la app de escritorio

El enlace de Ko-fi va en `.github/workflows/desktop.yml` (`VITE_DONATE_URL`, es público). En la web sale de la variable
`VITE_DONATE_URL` de Vercel.

## 2. Qué se sincroniza

| Dato | Dónde vive | ¿Se sincroniza? |
|---|---|---|
| Canciones, cifrados, tono original, **mi tono**, tono/rango en que se cantó | `localStorage` + Supabase | Sí |
| Sesiones y medleys guardados | `localStorage` + Supabase | Sí |
| Perfil y rango vocal | `localStorage` + Supabase | Sí |
| Letras descargadas (repertorio para reconocer sin red) | `localStorage` | No (se vuelven a bajar) |
| **Grabaciones de audio** | IndexedDB del dispositivo | **No** (pesan mucho: ~1 MB/min). Se descargan como archivo |

Conflictos: gana el cambio más reciente (`updated`). Borrados: marca `deleted` para que se propaguen.

## 3. Donaciones (no invasivas)

- Tarjeta **«❤ Apoya el proyecto»** en *Cuenta*, con botón de PayPal.
- Un recordatorio pequeño **solo al terminar una grabación**, como máximo **una vez cada 14 días**, y se cierra con ✕.
- Sin anuncios, sin funciones bloqueadas, sin rastreo.
- Si `VITE_DONATE_URL` está vacío, no aparece nada.

### ⚠ Tiendas de apps
- **App Store (iOS)**: Apple no permite enlaces a donaciones externas dentro de apps, salvo para **organizaciones sin fines de lucro registradas**. Para personas, las propinas deben ser compras dentro de la app (Apple se queda 15–30 %).
- **Google Play**: las donaciones deben usar *Google Play Billing*, salvo excepciones (ONG aprobadas).
- Por eso existe `VITE_STORE_BUILD=true`: al compilar para las tiendas **oculta** los botones de donación. La versión web/PWA (instalable desde el navegador) sí puede mostrar PayPal libremente.

## 4. Plataformas

| Plataforma | Cómo | Estado |
|---|---|---|
| Web (cualquier navegador) | Publicar `dist/` en Netlify / Vercel / Cloudflare Pages (gratis, HTTPS obligatorio para el micrófono) | Listo |
| Android, Windows, macOS, ChromeOS | **PWA**: botón «Instalar» en *Cuenta* o menú del navegador | Listo |
| iPhone / iPad | PWA: Safari → Compartir → «Agregar a inicio» | Listo (reconocimiento de voz limitado en Safari) |
| Google Play / App Store | **Capacitor** (`npx cap add android` / `ios`) envolviendo el mismo código | Siguiente paso |

Notas por plataforma:
- **Reconocimiento de letra por voz**: Chrome/Edge (escritorio y Android). Safari iOS lo soporta parcialmente; Brave y Firefox no. Para las apps nativas habrá que usar el reconocedor del sistema vía plugin de Capacitor.
- **Grabación**: Chrome/Edge/Android graban en `webm/opus`; Safari en `m4a`. Ambas funcionan.
- En celulares, la pantalla se mantiene encendida mientras el micrófono está activo (Wake Lock).
