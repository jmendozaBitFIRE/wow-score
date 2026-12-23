import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { safeNextPath } from '@/lib/safe-redirect'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // The 'next' param specifies where to redirect after successfully exchanging the code
  // Solo rutas internas: evita redirecciones abiertas como next=@evil.com o //evil.com
  const next = safeNextPath(searchParams.get('next'))

  if (code) {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)
    
    if (!error) {
      // Si todo sale bien, redirigimos a la ruta deseada
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  // El enlace de registro ya confirmó el correo en Supabase antes de llegar
  // aquí; si el cambio de código falla (p. ej. se abrió en otro navegador),
  // basta con iniciar sesión. Se le dice así en vez de mostrar un error.
  if (code && next.includes('confirmado=1')) {
    return NextResponse.redirect(`${origin}/login?confirmado=1`)
  }

  // Si hay error o no hay código, redirigimos a login
  return NextResponse.redirect(`${origin}/login?error=InvalidToken`)
}
