import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../route'
import { formatChargeDate } from '@/lib/trial-reminders'

const state = vi.hoisted(() => ({ subs: [] as unknown[], update: vi.fn() }))

vi.mock('@/lib/stripe', () => ({
  stripe: {
    subscriptions: {
      list: async function* () { yield* state.subs },
      update: state.update,
    },
  },
}))

const NOW = Date.UTC(2027, 0, 5, 16)
const inHours = (h: number) => NOW / 1000 + h * 3600
const fetchMock = vi.fn()
const SECRET = 'secreto-de-prueba-largo'

function sub(over: Record<string, unknown> = {}) {
  return {
    id: 'sub_1', status: 'trialing', trial_end: inHours(30), cancel_at_period_end: false, cancel_at: null,
    metadata: { company_id: 'co-1' },
    customer: { id: 'cus_1', email: 'ana@empresa.com', name: 'Ana <b>' },
    items: { data: [{ price: { unit_amount: 800, currency: 'usd', recurring: { interval: 'month' } } }] },
    ...over,
  }
}

const run = (auth = `Bearer ${SECRET}`) =>
  GET(new Request('http://localhost/api/cron/trial-reminders', { headers: { authorization: auth } }))

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  state.subs = [sub()]
  state.update.mockReset().mockResolvedValue({})
  fetchMock.mockReset().mockImplementation(async () => new Response('{}', { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('BREVO_API_KEY', 'llave')
  vi.stubEnv('CRON_SECRET', SECRET)
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://score.wowagency.com.mx')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('GET /api/cron/trial-reminders', () => {
  it('rechaza sin el secreto', async () => {
    expect((await run('Bearer otro')).status).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await run('Bearer ')).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('avisa con fecha, precio y enlace, y marca la suscripción', async () => {
    const res = await run()
    expect(await res.json()).toEqual({ sent: 1, failed: 0 })
    const mail = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(mail.to).toEqual([{ email: 'ana@empresa.com', name: 'Ana <b>' }])
    expect(mail.htmlContent).toContain('$8.00 USD al mes')
    expect(mail.htmlContent).toContain('6 de enero de 2027, 16:00')
    expect(mail.htmlContent).toContain('https://score.wowagency.com.mx/dashboard/subscription')
    expect(mail.htmlContent).not.toContain('<b>')
    expect(state.update).toHaveBeenCalledWith('sub_1', { metadata: { trial_reminder_for: String(inHours(30)) } })
  })

  it.each([
    ['faltan más de 48 horas', { trial_end: inHours(49) }],
    ['la prueba ya terminó', { trial_end: inHours(-1) }],
    ['ya canceló', { cancel_at_period_end: true }],
    ['ya se le avisó', { metadata: { company_id: 'co-1', trial_reminder_for: String(inHours(30)) } }],
    ['no es de Wow Score', { metadata: {} }],
  ])('no avisa si %s', async (_name, over) => {
    state.subs = [sub(over)]
    expect(await (await run()).json()).toEqual({ sent: 0, failed: 0 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('si un correo falla, no lo marca, sigue con los demás y responde 500', async () => {
    state.subs = [sub(), sub({ id: 'sub_2' })]
    fetchMock.mockImplementationOnce(async () => new Response('no', { status: 401 }))
    const res = await run()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ sent: 1, failed: 1 })
    expect(state.update).toHaveBeenCalledTimes(1)
    expect(state.update.mock.calls[0][0]).toBe('sub_2')
  })
})

it('formatChargeDate usa la hora del centro de México', () => {
  expect(formatChargeDate(Date.UTC(2027, 0, 1, 3, 5) / 1000)).toBe(
    '31 de diciembre de 2026, 21:05 (hora del centro de México)'
  )
})
