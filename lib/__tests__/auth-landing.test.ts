import { describe, it, expect } from 'vitest'
import { CONFIRMED_PATH, landingAuthRedirect, withConfirmedFlag } from '../auth-landing'

const qs = (s: string) => new URLSearchParams(s)

describe('withConfirmedFlag', () => {
  it('agrega confirmado=1 al confirmar el registro', () => {
    expect(withConfirmedFlag('/dashboard', 'email')).toBe('/dashboard?confirmado=1')
    expect(withConfirmedFlag('/dashboard', 'signup')).toBe('/dashboard?confirmado=1')
  })
  it('no lo duplica', () => {
    expect(withConfirmedFlag('/dashboard?confirmado=1', 'email')).toBe('/dashboard?confirmado=1')
  })
  it('no toca recuperar contraseña ni otras rutas', () => {
    expect(withConfirmedFlag('/reset-password', 'recovery')).toBe('/reset-password')
    expect(withConfirmedFlag('/dashboard/history', 'email')).toBe('/dashboard/history')
  })
})

describe('landingAuthRedirect', () => {
  it('un código de confirmación en la landing va al callback y luego al dashboard', () => {
    const to = landingAuthRedirect('/', qs('code=abc123'))!
    const url = new URL(to, 'https://x')
    expect(url.pathname).toBe('/auth/callback')
    expect(url.searchParams.get('code')).toBe('abc123')
    expect(url.searchParams.get('next')).toBe(CONFIRMED_PATH)
  })

  it('un token_hash en la landing va a /auth/confirm', () => {
    const to = landingAuthRedirect('/', qs('token_hash=t1&type=email&next=/dashboard'))!
    expect(to).toBe('/auth/confirm?token_hash=t1&type=email&next=%2Fdashboard')
  })

  it('un enlace vencido en la landing va a login con mensaje', () => {
    expect(landingAuthRedirect('/', qs('error=access_denied&error_code=otp_expired'))).toBe('/login?error=LinkExpired')
  })

  it('la landing normal y otras rutas no se tocan', () => {
    expect(landingAuthRedirect('/', qs(''))).toBeNull()
    expect(landingAuthRedirect('/', qs('utm_source=fb'))).toBeNull()
    expect(landingAuthRedirect('/dashboard', qs('code=abc'))).toBeNull()
  })
})
