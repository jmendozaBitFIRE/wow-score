// Reglas del formulario de contacto. Las usan el navegador (para avisar antes
// de enviar) y /api/contact (que es quien decide: nunca se confía en lo que
// validó el navegador).

// name: Brevo acepta máximo 70 caracteres en el nombre de replyTo.
export const CONTACT_LIMITS = { name: 70, email: 254, phone: 30, message: 3000 } as const

// Un humano tarda más que esto en llenar cuatro campos; un bot, no.
export const MIN_FILL_MS = 3000

export type ContactField = 'name' | 'email' | 'phone' | 'message' | 'privacy'
export type ContactErrors = Partial<Record<ContactField, string>>
export interface ContactData {
  name: string
  email: string
  phone: string
  message: string
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

// Campos de una línea: sin saltos ni caracteres de control, para que nadie
// meta encabezados o líneas falsas en el correo.
const singleLine = (v: unknown) => text(v).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()

export function validateContact(
  input: Record<string, unknown>
): { ok: true; data: ContactData } | { ok: false; errors: ContactErrors } {
  const data: ContactData = {
    name: singleLine(input.name),
    email: singleLine(input.email),
    phone: singleLine(input.phone),
    message: text(input.message),
  }
  const errors: ContactErrors = {}

  if (data.name.length < 2) errors.name = 'Escribe tu nombre y apellido.'
  else if (data.name.length > CONTACT_LIMITS.name) errors.name = `Máximo ${CONTACT_LIMITS.name} caracteres.`

  if (!data.email) errors.email = 'Escribe tu correo electrónico.'
  else if (data.email.length > CONTACT_LIMITS.email || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]{2,}$/.test(data.email))
    errors.email = 'Revisa tu correo: debe verse como nombre@empresa.com.'

  const digits = data.phone.replace(/\D/g, '').length
  if (!data.phone) errors.phone = 'Escribe tu teléfono.'
  else if (data.phone.length > CONTACT_LIMITS.phone || digits < 8 || digits > 15 || !/^[\d\s()+.-]+$/.test(data.phone))
    errors.phone = 'Revisa tu teléfono: usa de 8 a 15 dígitos, con lada.'

  if (data.message.length < 10) errors.message = 'Cuéntanos un poco más (mínimo 10 caracteres).'
  else if (data.message.length > CONTACT_LIMITS.message)
    errors.message = `Máximo ${CONTACT_LIMITS.message} caracteres.`

  if (input.privacy !== true) errors.privacy = 'Debes aceptar la política de privacidad.'

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, data }
}
