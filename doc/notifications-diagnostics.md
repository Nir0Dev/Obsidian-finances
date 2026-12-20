# Plan de diagnóstico, corrección y pruebas de notificaciones

**Estado** — Correcciones implementadas y pruebas automatizadas aprobadas (`pnpm test:notifications`, `pnpm lint`, `pnpm typecheck`, `pnpm build`). Pendiente desplegar a producción y confirmar recepción física en escritorio, iPhone instalado (PWA) y ejecución real del cron de las 09:00 ART.

## 1. Objetivo

Identificar y corregir los fallos de Web Push en escritorio y móvil. Verificar tanto el envío de prueba como los recordatorios automáticos, desde la suscripción hasta la recepción en el dispositivo.

## 2. Diagnóstico y correcciones

En producción se observaron tres rechazos HTTP 400 de Apple al enviar pruebas y errores de Next.js al prerenderizar `/dashboard/alerts`. Falta determinar el motivo del rechazo de Apple y reproducir el fallo de escritorio. Investigar ambos por separado.

- Corregir el cálculo de la fecha en Alertas para que se ejecute durante la solicitud y verificar el cambio de día en Buenos Aires.
- Recuperar el motivo específico del rechazo de Apple. Registrar únicamente códigos conocidos, proveedor, operación y estado HTTP. Distinguir el estado del proveedor del que devuelve la API de la aplicación.
- Verificar la correspondencia de las claves VAPID, los encabezados, el cifrado y la compatibilidad del proveedor utilizado por cada navegador.
- Comprobar el registro y la activación del Service Worker, los permisos del navegador y el alta, la renovación y la baja de cada suscripción.
- Sustituir los mensajes genéricos por indicaciones específicas para cada fallo. Distinguir permiso concedido, suscripción registrada, envío aceptado y recepción efectiva.

## 3. Entorno simulado y pruebas automatizadas

Reutilizar `node:test` y PGlite con datos ficticios, reloj controlado y simulaciones de Clerk, Web Push y respuestas HTTP. Ejecutar los manejadores reales de las rutas con dependencias simuladas. Centralizar las pruebas en `pnpm test:notifications`.

| Escenario | Resultado esperado |
|---|---|
| Permiso concedido y alta exitosa | Suscripción vinculada a la cuenta, sesión y dispositivo correctos |
| Permiso rechazado | Mensaje explicativo y alta detenida |
| Suscripción duplicada | Un único registro válido |
| Suscripción expirada | Posibilidad de volver a activar el dispositivo |
| Envío aceptado y evento push simulado | El Service Worker muestra el aviso y al pulsarlo abre o enfoca Alertas |
| HTTP 400 de Apple | Se identifica el motivo conocido y se maneja una respuesta vacía o desconocida |
| HTTP 401 o 403 de la API | Solicitud rechazada sin modificar datos ni enviar avisos |
| HTTP 404 o 410 del proveedor | Se retira la suscripción inválida |
| HTTP 429 | Se respeta el límite y se informa cuándo reintentar |
| HTTP 500, 503 o tiempo de espera agotado | Se identifica el fallo temporal y se comprueba el reintento en una ejecución posterior del cron |
| Pérdida y recuperación de conexión | La bandeja vuelve a sincronizarse sin duplicados |
| Gastos fijos y resúmenes pendientes | La bandeja incluye hoy y mañana. El push corresponde a mañana |
| Pago, cancelación o reprogramación | Se actualiza la bandeja y se evita el envío para la fecha anterior |
| Aviso marcado como leído | La lectura se conserva sin modificar el pago |
| Cron repetido | Se evita repetir un envío confirmado por dispositivo y día |
| Dos usuarios o cambio de sesión | Cada usuario accede a sus avisos y se evita enviar a la sesión anterior |

## 4. Verificación en navegador integrado

Reproducir el flujo en un entorno controlado. Abrir Alertas, activar notificaciones, aceptar o rechazar permisos, enviar una prueba, marcar un aviso como leído y desactivar el dispositivo. Inspeccionar la red, la consola y el estado del Service Worker en cada paso.

| Método | Ruta | Verificación |
|---|---|---|
| GET | `/api/push` | Disponibilidad y configuración pública |
| POST | `/api/push` | Alta, estado, prueba y baja |
| GET | `/api/alerts/inbox` | Recuperación, actualización y paginación |
| POST | `/api/alerts/inbox` | Marcado de lectura |
| GET | `/api/push/cron` | Ejecución autenticada desde el servidor de pruebas en un entorno aislado |

Registrar método, ruta, estado HTTP, estructura de la solicitud y respuesta, duración y errores de consola. Correlacionar cada fallo con los registros del servidor y del proveedor. Si no salió una solicitud, identificar qué operación del navegador falló antes del envío. Excluir credenciales, tokens, URL de suscripción y datos financieros de las evidencias.

Probar escritorio y emulación móvil. Confirmar la recepción real en escritorio y en un teléfono físico, especialmente en iPhone con la app instalada en la pantalla de inicio.

## 5. Validación final y documentación

- Ejecutar `pnpm test:notifications`, `pnpm lint` y `pnpm build`.
- Comprobar la recepción con la app abierta, en segundo plano y cerrada.
- Verificar los recordatorios de las 09:00 de Buenos Aires con reloj simulado y después observar la ejecución programada real.
- Confirmar el aislamiento entre cuentas y la ausencia de información financiera en los avisos del dispositivo.
- Actualizar este documento con el entorno, los pasos de reproducción, la causa confirmada, la corrección, los resultados y las verificaciones pendientes de cada incidente.

**Criterio de cierre** — Las pruebas automatizadas pasan, las causas de los fallos están identificadas y corregidas, y se confirmó la recepción efectiva en escritorio y móvil para los envíos de prueba y los recordatorios automáticos.

## 6. Registro de ejecución y resultados (2026-12-20)

- **Entorno analizado:** Producción en Vercel (`bingx-finanzas` / `obsidian-finances.com`, Next.js 16.4.6 con Cache Components, Node 24.x, región `gru1`) y entorno local de pruebas (`node:test` + PGlite).

### Incidentes diagnosticados y corregidos

1. **Error de prerenderizado en `/dashboard/alerts` (`blocking-prerender-current-time`)**
   - **Causa confirmada:** En `src/features/alerts/upcoming-push-deadlines.tsx`, `alertDays()` ejecutaba `new Date()` antes de `await connection()`.
   - **Corrección:** Se convirtió `alertDays()` en `async` invocando `await connection()` antes de leer la fecha y se extrajo `computeAlertDays(now)` para probar el cambio de día a las 00:00 de Buenos Aires (UTC-3).
2. **Fallos de suscripción y activación en escritorio (Chrome / Edge / Service Worker)**
   - **Causa confirmada:** `trustedPushEndpoint()` solo admitía `/fcm/send/...`, rechazando con HTTP 400 los endpoints actuales de Chrome (`/wp/...`) y de Microsoft Edge (`*.notify.windows.com/w/?token=...`). Además, `PushBanner` lanzaba `No worker` si el Service Worker aún no se había registrado, reutilizaba suscripciones con clave VAPID anterior, y `public/obsidian-worker.js` no ejecutaba `skipWaiting()` ni `clients.claim()`.
   - **Corrección:** Se habilitaron los endpoints válidos de Chrome `/wp/` y Edge WNS (manteniendo el rechazo de HTTP, spoofing, parámetros extra y direcciones privadas), se agregó `ensureWorker()` y `subscriptionMatchesKey()`, y se completó el ciclo de vida del Service Worker (`install`, `activate` y coincidencia por `pathname` en `notificationclick`).
3. **Rechazos HTTP 400 de Apple (`web.push.apple.com`) y diagnósticos genéricos**
   - **Causa confirmada en producción (`dpl_3SF9QgVoLGfrvELgTjd7fJFnqN5q`):** Los logs capturaron `web_push_delivery_failed { operation: 'test', provider: 'web.push.apple.com', providerStatus: 400, reason: 'BadWebPushTopic', outcome: 'failed' }`. Apple Web Push rechazaba el encabezado HTTP `Topic` enviado por `deliverPush()`. Anteriormente, `deliverPush()` descartaba el cuerpo de respuesta del proveedor, no recortaba espacios ni validaba la correspondencia del par P-256 en `PUSH_VAPID_*`, y `/api/push` colapsaba rechazos del proveedor en un `503` genérico.
   - **Corrección:** Se omitió el encabezado HTTP `Topic` al enviar a `web.push.apple.com` (manteniendo `tag` en el payload/Service Worker para agrupar avisos). Además, se agregó validación estricta del par VAPID y del contacto (`mailto:` o `https:` no-localhost) en `src/features/push/config.ts`, envío explícito con `contentEncoding: "aes128gcm"` y `urgency`, extracción segura de motivos conocidos mediante allowlist (`extractKnownPushReason`) sin registrar credenciales ni cuerpos crudos, separación de códigos HTTP de la API (`401`, `403`, `400`, `409`, `410`, `422`, `429` con `Retry-After`, `502` rechazo del proveedor con `providerStatus` y `reason`, `503` indisponibilidad, `504` timeout) y mensajes específicos en `PushBanner` distinguiendo permiso, registro, envío aceptado y cada fallo.

### Validaciones ejecutadas

- `pnpm test:notifications`: **14/14** pruebas aprobadas (VAPID, endpoints de escritorio/móvil, cambio de día ART, Apple 400 con motivo conocido/vacío/desconocido, `/api/push` 401/403/400/409/410/429/502/503/504, `/api/push/cron` con reintento, deduplicación diaria y revocación de sesión, `/api/alerts/inbox` con aislamiento entre usuarios y lectura sin pago, Service Worker y mensajes de UI).
- `pnpm typecheck`: sin errores.
- `pnpm lint`: **0 errores** (1 warning preexistente en `tests/data-portability/data-portability.test.mjs`).
- `pnpm build`: compilación y generación de las 24 rutas exitosas, incluyendo `◐ /dashboard/alerts`.

### Verificaciones pendientes tras desplegar

- Desplegar estos cambios a producción y repetir una prueba desde iPhone (PWA instalada) para confirmar si el HTTP 400 de Apple queda resuelto o capturar el `reason` exacto en los logs de Vercel (`web_push_delivery_failed`).
- Confirmar recepción visual real en escritorio (Chrome/Edge) y en iPhone físico con la app abierta, en segundo plano y cerrada.
- Observar la ejecución programada real de las 09:00 de Buenos Aires en los logs de producción.
