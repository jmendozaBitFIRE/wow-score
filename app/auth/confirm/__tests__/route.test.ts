import { describe, it, expect, beforeEach, vi } from 'vitest'
import { GET } from '../route'

const state = vi.hoisted(() => ({
  verifyArgs: null as Record<string, unknown> | null,
  verifyError: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () =>
    Promise.resolve({
      auth: {
        verifyOtp: (args: Record<string, unknown>) => {
          state.verifyArgs = args
          return Promise.resolve({ data: {}, error: state.verifyError })
        },
      },
    }),
}))

const get = (qs: string) => GET(new Request(`https://score.wowagency.com.mx/auth/confirm?${qs}`))

beforeEach(() => {
  state.verifyArgs = null
  state.verifyError = null
})

describe('GET /auth/confirm', () => {
  it('valida el token y lleva a next', async () => {
    const res = await get('token_hash=abc&type=recovery&next=/reset-password')
    expect(state.verifyArgs).toEqual({ type: 'recovery', token_hash: 'abc' })
    expect(res.headers.get('location')).toBe('https://score.wowagency.com.mx/reset-password')
  })

  it('al confirmar el registro llega al dashboard con el mensaje de bienvenida', async () => {
    const res = await get('token_hash=abc&type=email')
    expect(res.headers.get('location')).toBe('https://score.wowagency.com.mx/dashboard?confirmado=1')
  })

  it('con la plantilla de correo (next=/dashboard) también muestra el mensaje', async () => {
    const res = await get('token_hash=abc&type=email&next=/dashboard')
    expect(res.headers.get('location')).toBe('https://score.wowagency.com.mx/dashboard?confirmado=1')
  })

  it('no permite redirigir a otro dominio', async () => {
    const res = await get('token_hash=abc&type=email&next=//evil.com')
    expect(res.headers.get('location')).toBe('https://score.wowagency.com.mx/dashboard?confirmado=1')
  })

  it('token inválido manda a login con error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.verifyError = { message: 'Token has expired or is invalid' }
    const res = await get('token_hash=abc&type=recovery&next=/reset-password')
    expect(res.headers.get('location')).toBe('https://score.wowagency.com.mx/login?error=InvalidToken')
  })

  it('tipo no permitido o sin token: no llama a Supabase', async () => {
    await get('token_hash=abc&type=sms')
    await get('type=recovery')
    expect(state.verifyArgs).toBeNull()
  })
})
