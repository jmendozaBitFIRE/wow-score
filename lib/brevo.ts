import type { ContactData } from '@/lib/contact-form'
import { CONTACT_EMAIL } from '@/lib/site'

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const SENDER = { name: 'WOW Score', email: 'no-reply@wowagency.com.mx' }

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

interface BrevoEmail {
  to: { email: string; name?: string }
  replyTo: { email: string; name?: string }
  subject: string
  htmlContent: string
  tag: string
}

// Lanza un error si falta la llave, si Brevo lo rechaza o si no contesta.
async function sendEmail({ to, replyTo, subject, htmlContent, tag }: BrevoEmail): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY?.trim()
  if (!apiKey) throw new Error('falta la variable BREVO_API_KEY')

  const res = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: SENDER, to: [to], replyTo, subject, htmlContent, tags: [tag] }),
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) {
    // Brevo devuelve { code, message }: dice si es la llave, la IP o el remitente.
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    throw new Error(`HTTP ${res.status} ${detail}`)
  }
}

// Envía el mensaje del formulario de contacto al correo de WOW. "Responder"
// en el correo le contesta a quien escribió (replyTo), no a no-reply.
export async function sendContactEmail({ name, email, phone, message }: ContactData): Promise<void> {
  const rows = [['Nombre', name], ['Correo', email], ['Teléfono', phone]]
  const htmlContent =
    '<p>Nuevo mensaje desde el formulario de contacto de WOW Score.</p><p>' +
    rows.map(([label, value]) => `<strong>${label}:</strong> ${escapeHtml(value)}`).join('<br>') +
    `</p><p><strong>Mensaje:</strong><br>${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>` +
    '<p>Aceptó la política de privacidad. Responde a este correo para contestarle.</p>'

  await sendEmail({
    to: { email: CONTACT_EMAIL },
    replyTo: { email, name },
    subject: `Contacto WOW Score: ${name}`,
    htmlContent,
    tag: 'contacto-landing',
  })
}

export interface TrialReminder {
  email: string
  name: string | null
  chargeDate: string // p. ej. "3 de enero de 2027, 14:05 (hora del centro de México)"
  price: string // p. ej. "$8.00 USD al mes"
  manageUrl: string
}

// Avisa a quien está en prueba que se acerca su primer cobro.
export async function sendTrialReminderEmail(r: TrialReminder): Promise<void> {
  const htmlContent =
    `<p>Hola${r.name ? ` ${escapeHtml(r.name)}` : ''}:</p>` +
    '<p>Tu prueba gratis de WOW Score está por terminar.</p>' +
    `<p><strong>Fecha del cobro:</strong> ${escapeHtml(r.chargeDate)}<br>` +
    `<strong>Precio de tu plan:</strong> ${escapeHtml(r.price)}</p>` +
    '<p>Si quieres seguir, no tienes que hacer nada: el cobro es automático a la tarjeta que registraste ' +
    'y se renueva hasta que canceles.</p>' +
    '<p>Si no quieres continuar, cancela antes de esa fecha y no se te cobra nada:</p>' +
    `<p><a href="${escapeHtml(r.manageUrl)}">Ver o cancelar mi suscripción</a></p>` +
    '<p>¿Dudas? Responde a este correo.</p><p>El equipo de WOW Score</p>'

  await sendEmail({
    to: { email: r.email, ...(r.name && { name: r.name }) },
    replyTo: { email: CONTACT_EMAIL, name: 'WOW Score' },
    subject: 'Tu prueba de WOW Score está por terminar',
    htmlContent,
    tag: 'fin-de-prueba',
  })
}
