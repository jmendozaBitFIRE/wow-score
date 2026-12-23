import { describe, it, expect, beforeEach, vi } from 'vitest'

const state = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  company: { id: 'co-1', stripe_customer_id: 'cus_old', trial_used: false } as Record<string, unknown>,
  customerExists: true,
  liveSubs: [] as Array<{ id: string; status: string }>,
  openSessions: [] as Array<{ id: string }>,
  expired: [] as string[],
  sessionArgs: null as Record<string, unknown> | null,
  companyUpdates: [] as Record<string, unknown>[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'plan_prices') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { stripe_price_id: 'price_1' }, error: null }),
        }
        return chain
      }
      if (table === 'profiles') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          single: async () => ({ data: { company_id: 'co-1', email: 'ana@empresa.com', full_name: 'Ana' }, error: null }),
        }
        return chain
      }
      // companies
      return {
        select: () => ({ eq: () => ({ single: async () => ({ data: state.company, error: null }) }) }),
        update: (data: Record<string, unknown>) => ({
          eq: async () => {
            state.companyUpdates.push(data)
            return { error: null }
          },
        }),
      }
    },
  }),
}))

vi.mock('@/lib/stripe', () => ({
  isStripeLiveMode: () => false,
  stripe: {
    customers: {
      retrieve: async () => {
        if (!state.customerExists) {
          throw Object.assign(new Error('No such customer'), { code: 'resource_missing', statusCode: 404 })
        }
        return { id: 'cus_old' }
      },
      create: async () => ({ id: 'cus_new' }),
    },
    subscriptions: { list: async () => ({ data: state.liveSubs }) },
    checkout: {
      sessions: {
        list: async () => ({ data: state.openSessions }),
        expire: async (id: string) => {
          state.expired.push(id)
          return {}
        },
        create: async (args: Record<string, unknown>) => {
          state.sessionArgs = args
          return { url: 'https://checkout.stripe.com/c/pay/cs_test_1' }
        },
      },
    },
  },
}))

import { POST } from '../route'

const post = (body: unknown = { plan: 'wow_score_monthly' }) =>
  POST(new Request('https://score.wowagency.com.mx/api/stripe/checkout', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  state.user = { id: 'user-1' }
  state.company = { id: 'co-1', stripe_customer_id: 'cus_old', trial_used: false }
  state.customerExists = true
  state.liveSubs = []
  state.openSessions = []
  state.expired = []
  state.sessionArgs = null
  state.companyUpdates = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/stripe/checkout', () => {
  it('sin sesión responde 401', async () => {
    state.user = null
    expect((await post()).status).toBe(401)
  })

  it('no abre un segundo checkout si ya hay una suscripción en prueba', async () => {
    state.liveSubs = [{ id: 'sub_1', status: 'trialing' }]
    const res = await post()
    expect(res.status).toBe(409)
    expect(state.sessionArgs).toBeNull()
  })

  it('no abre un segundo checkout si ya hay una suscripción activa', async () => {
    state.liveSubs = [{ id: 'sub_1', status: 'active' }]
    expect((await post()).status).toBe(409)
  })

  it('con una suscripción vieja cancelada sí deja suscribirse', async () => {
    state.liveSubs = [{ id: 'sub_old', status: 'canceled' }]
    expect((await post()).status).toBe(200)
  })

  it('si el cliente guardado no existe en este modo de Stripe, crea uno nuevo y lo usa', async () => {
    state.customerExists = false
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.companyUpdates).toEqual([{ stripe_customer_id: 'cus_new' }])
    expect(state.sessionArgs).toMatchObject({ customer: 'cus_new' })
  })

  it('cierra checkouts abiertos antes de crear uno nuevo (evita dos suscripciones)', async () => {
    state.openSessions = [{ id: 'cs_open_1' }]
    await post()
    expect(state.expired).toEqual(['cs_open_1'])
  })

  it('primera vez: 5 días de prueba, tarjeta obligatoria y texto de cobro automático', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' })
    const args = state.sessionArgs as {
      payment_method_collection: string
      subscription_data: { trial_period_days?: number; trial_settings?: unknown }
      custom_text: { submit: { message: string } }
    }
    expect(args.payment_method_collection).toBe('always')
    expect(args.subscription_data.trial_period_days).toBe(5)
    expect(args.subscription_data.trial_settings).toEqual({ end_behavior: { missing_payment_method: 'cancel' } })
    expect(args.custom_text.submit.message).toContain('Hoy no se te cobra nada')
  })

  it('si ya usó la prueba, no da otra y avisa que se cobra hoy', async () => {
    state.company = { ...state.company, trial_used: true }
    await post()
    const args = state.sessionArgs as {
      subscription_data: { trial_period_days?: number }
      custom_text: { submit: { message: string } }
    }
    expect(args.subscription_data.trial_period_days).toBeUndefined()
    expect(args.custom_text.submit.message).toContain('Se cobra hoy')
  })

  it('plan inválido responde 400', async () => {
    expect((await post({ plan: 'DROP TABLE' })).status).toBe(400)
  })
})
