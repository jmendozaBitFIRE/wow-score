import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '../route'

const state = vi.hoisted(() => ({
  keys: [] as string[],
  blocked: '' as string,
}))

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (key: string) => {
    state.keys.push(key)
    return Promise.resolve(!(state.blocked && key.startsWith(state.blocked)))
  },
}))

const fetchMock = vi.fn()

const VALID = {
  name: 'Ana López',
  email: 'ana@empresa.com',
  phone: '+52 55 1234 5678',
  message: 'Quiero saber más del plan.',
  privacy: true,
  fax_alterno: '',
  elapsedMs: 20_000,
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request('http://localhost/api/contact', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.7', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )
}

beforeEach(() => {
  state.keys = []
  state.blocked = ''
  fetchMock.mockReset().mockResolvedValue(new Response('{"messageId":"<1>"}', { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('BREVO_API_KEY', 'llave-de-prueba')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body)

describe('POST /api/contact', () => {
  it('envía a hola@ desde no-reply@ y se responde a quien escribió', async () => {
    const res = await post(VALID)
    expect(res.status).toBe(200)
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.brevo.com/v3/smtp/email')
    expect(fetchMock.mock.calls[0][1].headers['api-key']).toBe('llave-de-prueba')
    expect(sent()).toMatchObject({
      sender: { name: 'WOW Score', email: 'no-reply@wowagency.com.mx' },
      to: [{ email: 'hola@wowagency.com.mx' }],
      replyTo: { name: 'Ana López', email: 'ana@empresa.com' },
    })
  })

  it('escapa el HTML y quita saltos de línea de los campos de una línea', async () => {
    await post({ ...VALID, name: 'Ana\r\nBcc: x@y.com', message: '<img src=x onerror=alert(1)> hola' })
    expect(sent().subject).toBe('Contacto WOW Score: Ana Bcc: x@y.com')
    expect(sent().htmlContent).not.toContain('<img')
  })

  it.each([
    ['name', ''],
    ['email', 'ana@empresa'],
    ['email', 'ana@empresa.com,otro@x.com'],
    ['phone', '123'],
    ['message', 'hola'],
    ['message', 'x'.repeat(3001)],
    ['privacy', false],
    ['privacy', 'true'],
  ])('rechaza %s = %j y no envía nada', async (field, value) => {
    const res = await post({ ...VALID, [field]: value })
    expect(res.status).toBe(400)
    expect((await res.json()).errors).toHaveProperty(field)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['campo trampa lleno', { fax_alterno: 'spam' }],
    ['llenado instantáneo', { elapsedMs: 200 }],
    ['sin tiempo de llenado', { elapsedMs: undefined }],
  ])('bloquea bots: %s', async (_name, extra) => {
    const res = await post({ ...VALID, ...extra })
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['contact:ip:', 'contact:global'])('respeta el límite %s', async (blocked) => {
    state.blocked = blocked
    const res = await post(VALID)
    expect(res.status).toBe(429)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cuenta por IP sin guardar la IP', async () => {
    await post(VALID)
    await post(VALID, { 'x-real-ip': '203.0.113.8' })
    const ipKeys = state.keys.filter((k) => k.startsWith('contact:ip:'))
    expect(new Set(ipKeys).size).toBe(2)
    expect(ipKeys.join()).not.toContain('203.0.113')
  })

  it('devuelve error si Brevo lo rechaza, no contesta o falta la llave', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"unauthorized"}', { status: 401 }))
    expect((await post(VALID)).status).toBe(502)
    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    const res = await post(VALID)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toContain('hola@wowagency.com.mx')
    vi.stubEnv('BREVO_API_KEY', '')
    expect((await post(VALID)).status).toBe(502)
  })

  it('rechaza cuerpos que no son JSON', async () => {
    expect((await post('a=1', { 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415)
    expect((await post('{')).status).toBe(400)
    expect((await post('[]')).status).toBe(400)
  })
})
