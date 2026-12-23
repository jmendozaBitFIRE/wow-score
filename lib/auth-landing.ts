// A dónde llega la persona después de dar clic en el enlace de "Confirma tu
// cuenta". Siempre al dashboard, con ?confirmado=1 para mostrarle un mensaje
// claro, nunca a la landing.
export const CONFIRMED_PATH = '/dashboard?confirmado=1'

// Tipos de enlace de Supabase que confirman un correo de registro.
const SIGNUP_TYPES = new Set(['signup', 'email'])

// Agrega confirmado=1 al destino (ya validado como ruta interna) de un enlace
// de confirmación de registro. No toca los de recuperar contraseña.
export function withConfirmedFlag(next: string, type: string | null): string {
  if (!type || !SIGNUP_TYPES.has(type)) return next
  const url = new URL(next, 'http://x')
  if (url.pathname !== '/dashboard') return next
  url.searchParams.set('confirmado', '1')
  return `${url.pathname}${url.search}`
}

// Si Supabase no reconoce el enlace de regreso (no está en Redirect URLs),
// manda a la persona a la "Site URL" (la landing) con el código o el error en
// la URL. Esto decide a dónde reenviarla para que no se quede en la landing.
// Devuelve null si no hay nada que hacer.
export function landingAuthRedirect(pathname: string, params: URLSearchParams): string | null {
  if (pathname !== '/') return null

  const code = params.get('code')
  if (code) {
    const qs = new URLSearchParams({ code, next: CONFIRMED_PATH })
    return `/auth/callback?${qs.toString()}`
  }

  const tokenHash = params.get('token_hash')
  const type = params.get('type')
  if (tokenHash && type) {
    const qs = new URLSearchParams({ token_hash: tokenHash, type })
    const next = params.get('next')
    if (next) qs.set('next', next)
    return `/auth/confirm?${qs.toString()}`
  }

  // p. ej. ?error=access_denied&error_code=otp_expired (enlace viejo o ya usado)
  if (params.get('error_code') || params.get('error_description')) {
    return '/login?error=LinkExpired'
  }

  return null
}
