import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'
import { sendContactEmail } from '@/lib/brevo'
import { MIN_FILL_MS, validateContact } from '@/lib/contact-form'
import { checkRateLimit } from '@/lib/rate-limit'
import { CONTACT_EMAIL } from '@/lib/site'

const IP_LIMIT = { max: 5, windowSeconds: 60 * 60 }
// Tope de todo el sitio. Brevo también envía los correos de registro y de
// contraseña: un ataque desde muchas IPs no debe acabarse esa cuota.
const GLOBAL_LIMIT = { max: 100, windowSeconds: 24 * 60 * 60 }
const MAX_BODY_CHARS = 20_000

const SEND_ERROR = `No pudimos enviar tu mensaje. Intenta de nuevo en unos minutos o escríbenos a ${CONTACT_EMAIL}.`

const fail = (status: number, error: string, errors?: object) =>
  NextResponse.json({ error, ...(errors && { errors }) }, { status })

// En Vercel estas cabeceras las pone la plataforma, no quien hace la petición.
function clientIp(request: Request): string {
  return (
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'desconocida'
  )
}

// La IP es un dato personal: en la base solo se guarda una huella con llave.
function ipKey(ip: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32)
}

// Endpoint público (sin sesión): lo usa el formulario de contacto de la landing.
export async function POST(request: Request) {
  // Exigir JSON obliga al navegador a pedir permiso (CORS) si el formulario
  // está en otro sitio, y aquí no se concede.
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return fail(415, 'Formato no válido.')
  }

  const raw = await request.text()
  if (raw.length > MAX_BODY_CHARS) return fail(413, 'El mensaje es demasiado largo.')

  let body: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('no es un objeto')
    body = parsed as Record<string, unknown>
  } catch {
    return fail(400, 'Formato no válido.')
  }

  // Trampas para bots: un campo que las personas no ven y un tiempo mínimo de
  // llenado. Se responde con error y no con un éxito falso, por si alguna vez
  // atrapan a una persona real.
  const filledTrap = body.fax_alterno !== undefined && body.fax_alterno !== ''
  const tooFast = typeof body.elapsedMs !== 'number' || !(body.elapsedMs >= MIN_FILL_MS)
  if (filledTrap || tooFast) {
    console.warn('[contact] bloqueado como spam:', filledTrap ? 'campo trampa' : 'tiempo de llenado')
    return fail(400, SEND_ERROR)
  }

  const result = validateContact(body)
  if (!result.ok) return fail(400, 'Revisa los campos marcados.', result.errors)

  if (!(await checkRateLimit(`contact:ip:${ipKey(clientIp(request))}`, IP_LIMIT.max, IP_LIMIT.windowSeconds))) {
    return fail(429, `Ya recibimos varios mensajes tuyos. Intenta de nuevo en una hora o escríbenos a ${CONTACT_EMAIL}.`)
  }
  if (!(await checkRateLimit('contact:global', GLOBAL_LIMIT.max, GLOBAL_LIMIT.windowSeconds))) {
    console.error('[contact] se alcanzó el tope diario del formulario')
    return fail(429, SEND_ERROR)
  }

  try {
    await sendContactEmail(result.data)
  } catch (err) {
    console.error('[contact] Brevo no aceptó el correo:', err instanceof Error ? err.message : err)
    return fail(502, SEND_ERROR)
  }

  return NextResponse.json({ ok: true })
}
