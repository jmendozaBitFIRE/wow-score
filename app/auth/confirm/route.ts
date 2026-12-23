import { NextResponse } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { safeNextPath } from '@/lib/safe-redirect'
import { withConfirmedFlag } from '@/lib/auth-landing'

// Enlaces de los correos de Supabase Auth (confirmar cuenta, recuperar
// contraseña, invitación). Las plantillas apuntan aquí, en el dominio de Wow
// Score, con `token_hash`, en vez de al dominio de Supabase. El token se
// valida en el servidor, así que funciona aunque el correo se abra en otro
// dispositivo o navegador.
const ALLOWED_TYPES: EmailOtpType[] = ['email', 'signup', 'recovery', 'invite', 'email_change']

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const next = safeNextPath(searchParams.get('next'))

  if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
    const supabase = await createClient()
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) {
      return NextResponse.redirect(`${origin}${withConfirmedFlag(next, type)}`)
    }
    console.error('[auth/confirm] verifyOtp error:', error.message)
  }

  return NextResponse.redirect(`${origin}/login?error=InvalidToken`)
}
