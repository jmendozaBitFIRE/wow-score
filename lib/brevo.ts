import type { ContactData } from '@/lib/contact-form'
import { CONTACT_EMAIL } from '@/lib/site'

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const SENDER = { name: 'WOW Score', email: 'no-reply@wowagency.com.mx' }

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// Envía el mensaje del formulario de contacto al correo de WOW. "Responder"
// en el correo le contesta a quien escribió (replyTo), no a no-reply.
// Lanza un error si falta la llave, si Brevo lo rechaza o si no contesta.
export async function sendContactEmail({ name, email, phone, message }: ContactData): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY?.trim()
  if (!apiKey) throw new Error('falta la variable BREVO_API_KEY')

  const rows = [['Nombre', name], ['Correo', email], ['Teléfono', phone]]
  const htmlContent =
    '<p>Nuevo mensaje desde el formulario de contacto de WOW Score.</p><p>' +
    rows.map(([label, value]) => `<strong>${label}:</strong> ${escapeHtml(value)}`).join('<br>') +
    `</p><p><strong>Mensaje:</strong><br>${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>` +
    '<p>Aceptó la política de privacidad. Responde a este correo para contestarle.</p>'

  const res = await fetch(BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: SENDER,
      to: [{ email: CONTACT_EMAIL }],
      replyTo: { email, name },
      subject: `Contacto WOW Score: ${name}`,
      htmlContent,
      tags: ['contacto-landing'],
    }),
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) {
    // Brevo devuelve { code, message }: dice si es la llave, la IP o el remitente.
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    throw new Error(`HTTP ${res.status} ${detail}`)
  }
}
