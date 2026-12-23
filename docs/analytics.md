# Medición: Google Tag Manager y Analytics

Tag Manager (`GTM-WJJHW2NR`) se carga desde el código. Analytics (`G-0RP5RL8YH3`) vive **dentro** de Tag Manager: no se
instala `gtag.js` aparte, porque contaría doble las visitas.

## Cuándo se carga

Se necesitan las tres cosas:

1. Es el deployment de **producción** de Vercel (`VERCEL_ENV=production`).
2. `NEXT_PUBLIC_GTM_ID` tiene un ID válido.
3. La persona dio **Aceptar** en el aviso de cookies.

En local y en previews no se carga nada de Google, pero con "Aceptar" los eventos sí llegan a `window.dataLayer`.

Si la persona rechaza, no se carga nada ni se guarda ningún evento. Puede cambiar su decisión en el pie de la landing,
en "Configurar cookies". Si retira el permiso se borran las cookies `_ga` y la página se recarga.

## Eventos

| Evento | Cuándo | Parámetros |
|---|---|---|
| `whatsapp_click` | Clic en el botón flotante | `button_location` |
| `sign_up_click` | Clic en un botón que lleva a crear cuenta | `button_location`: `header`, `header_mobile`, `hero`, `como_funciona`, `ventajas`, `precios`, `footer`, `login` |
| `sign_up` | La cuenta se creó (antes de confirmar el correo) | `method` |
| `login` | Inicio de sesión con contraseña | `method` |
| `evaluation_completed` | El análisis terminó bien | `medio`, `objetivo` |
| `first_evaluation` | Además, si es la primera de esa persona | `medio`, `objetivo` |
| `begin_checkout` | Stripe abrió la página de pago | `with_trial`, `ecommerce` |
| `trial_start` | Stripe confirmó el inicio de la prueba | `plan`, `stripe_mode` |
| `purchase` | Stripe confirmó un cobro mayor a $0 | `purchase_type` (`first` o `renewal`), `stripe_mode`, `ecommerce` con `transaction_id` |
| `generate_lead` | El servidor confirmó el envío del formulario | `form_name` |

Ningún evento lleva nombre, correo ni empresa. `lib/analytics.ts` tiene la lista cerrada de parámetros.

## Cómo se evitan los duplicados

- `sign_up` y `login`: el servidor deja una cookie de un solo uso que se borra al leerla.
- `trial_start` y `purchase`: el webhook de Stripe los guarda en `analytics_conversions` (un registro por prueba o
  factura) y el panel los reclama una sola vez.
- Los demás salen de una acción de la persona, no de cargar la página.

## Límites

- El cobro del día 5 y las renovaciones ocurren sin la persona presente. `purchase` se manda la **siguiente vez que el
  propietario abre el panel**, con fecha de ese momento. Si no vuelve o rechaza las cookies, no llega a Analytics. Para
  ingresos exactos, la fuente es Stripe.
- Con llaves de prueba de Stripe, `stripe_mode` es `test` y las etiquetas de `trial_start` y `purchase` no se disparan.

## Importar las etiquetas

Archivo: `docs/gtm-wow-score-eventos.json`. Trae 10 etiquetas de evento, sus activadores y variables. No trae la
etiqueta de Google. Al importarlo elige **Combinar**, nunca **Sobrescribir**, que borra lo que ya tiene el contenedor.
