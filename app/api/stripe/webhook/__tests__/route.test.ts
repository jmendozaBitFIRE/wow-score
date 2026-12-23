import { describe, it, expect, beforeEach, vi } from 'vitest'

const PLAN = {
  plan_key: 'wow_score_monthly',
  display_name: 'WOW Score',
  stripe_price_id: 'price_1',
  max_members: 1,
  monthly_credits: 100,
  trial_credits: 1,
  billing_interval: 'month',
  livemode: false,
  is_active: true,
}

const state = vi.hoisted(() => ({
  event: null as Record<string, unknown> | null,
  claimError: null as { message: string; code?: string } | null,
  claimed: [] as string[],
  released: [] as string[],
  updateError: null as { message: string } | null,
  updateRows: [{ id: 'co-1' }] as Array<{ id: string }>,
  updates: [] as Array<{ data: Record<string, unknown>; customer: string }>,
  subscription: { id: 'sub_1', status: 'active', metadata: { plan: 'wow_score_monthly' }, items: { data: [] } } as Record<string, unknown>,
  retrieveError: null as Error | null,
  liveSubs: [] as Array<{ id: string; status: string }>,
}))

vi.mock('@/lib/stripe', () => ({
  stripe: {
    webhooks: { constructEventAsync: async () => state.event },
    subscriptions: {
      retrieve: async () => {
        if (state.retrieveError) throw state.retrieveError
        return state.subscription
      },
      list: async () => ({ data: state.liveSubs }),
    },
  },
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'stripe_webhook_events') {
        return {
          insert: (row: { id: string }) => {
            if (!state.claimError) state.claimed.push(row.id)
            return Promise.resolve({ error: state.claimError })
          },
          delete: () => ({
            eq: (_c: string, id: string) => {
              state.released.push(id)
              return Promise.resolve({ error: null })
            },
          }),
        }
      }
      if (table === 'companies') {
        return {
          update: (data: Record<string, unknown>) => ({
            eq: (_c: string, customer: string) => ({
              select: () => {
                state.updates.push({ data, customer })
                return Promise.resolve({
                  data: state.updateError ? null : state.updateRows,
                  error: state.updateError,
                })
              },
            }),
          }),
        }
      }
      // plan_prices (findPlan)
      const found = { maybeSingle: () => Promise.resolve({ data: PLAN, error: null }) }
      return { select: () => ({ eq: () => ({ ...found, limit: () => found }) }) }
    },
  }),
}))

import { POST } from '../route'

function post() {
  return POST(
    new Request('https://score.wowagency.com.mx/api/stripe/webhook', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=x' },
      body: '{}',
    })
  )
}

const invoicePaid = (id = 'evt_paid_1') => ({
  id,
  type: 'invoice.paid',
  data: {
    object: {
      customer: 'cus_1',
      parent: { subscription_details: { subscription: 'sub_1' } },
    },
  },
})

beforeEach(() => {
  state.event = null
  state.claimError = null
  state.claimed = []
  state.released = []
  state.updateError = null
  state.updateRows = [{ id: 'co-1' }]
  state.updates = []
  state.subscription = { id: 'sub_1', status: 'active', metadata: { plan: 'wow_score_monthly' }, items: { data: [] } }
  state.retrieveError = null
  state.liveSubs = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('POST /api/stripe/webhook', () => {
  it('invoice.paid asigna los créditos del plan y borra los de la prueba', async () => {
    state.event = invoicePaid()
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.claimed).toEqual(['evt_paid_1'])
    expect(state.updates).toHaveLength(1)
    expect(state.updates[0].data).toMatchObject({
      subscription_status: 'active',
      monthly_credits: 100,
      trial_credits: 0,
    })
  })

  it('el mismo evento repetido no asigna créditos dos veces', async () => {
    state.event = invoicePaid()
    state.claimError = { message: 'duplicate key', code: '23505' }
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ duplicate: true })
    expect(state.updates).toHaveLength(0)
  })

  it('si la base no guarda, responde 500 y libera el evento para que Stripe reintente', async () => {
    state.event = invoicePaid()
    state.updateError = { message: 'connection refused' }
    const res = await post()
    expect(res.status).toBe(500)
    expect(state.released).toEqual(['evt_paid_1'])
  })

  it('si no puede registrar el evento (base caída), responde 500 sin procesar', async () => {
    state.event = invoicePaid()
    state.claimError = { message: 'timeout' }
    const res = await post()
    expect(res.status).toBe(500)
    expect(state.updates).toHaveLength(0)
  })

  it('si Stripe falla al leer la suscripción, responde 500 (antes daba 10 créditos por defecto)', async () => {
    state.event = invoicePaid()
    state.retrieveError = new Error('Stripe caído')
    const res = await post()
    expect(res.status).toBe(500)
    expect(state.updates).toHaveLength(0)
    expect(state.released).toEqual(['evt_paid_1'])
  })

  it('la factura de $0 de la prueba no asigna créditos mensuales', async () => {
    state.event = invoicePaid()
    state.subscription = { ...state.subscription, status: 'trialing' }
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.updates).toHaveLength(0)
  })

  it('una empresa que no está en la base no es error (no se reintenta para siempre)', async () => {
    state.event = invoicePaid()
    state.updateRows = []
    const res = await post()
    expect(res.status).toBe(200)
  })

  it('subscription.created en prueba da el crédito de prueba y marca la prueba como usada', async () => {
    state.event = {
      id: 'evt_created',
      type: 'customer.subscription.created',
      data: {
        object: {
          customer: 'cus_1',
          status: 'trialing',
          trial_end: 1_800_000_000,
          metadata: { plan: 'wow_score_monthly' },
          items: { data: [] },
        },
      },
    }
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.updates[0].data).toMatchObject({
      subscription_status: 'trialing',
      trial_credits: 1,
      trial_used: true,
      subscription_plan: 'wow_score_monthly',
    })
  })

  it('subscription.deleted apaga la cuenta', async () => {
    state.event = {
      id: 'evt_deleted',
      type: 'customer.subscription.deleted',
      data: { object: { customer: 'cus_1', status: 'canceled', metadata: {}, items: { data: [] } } },
    }
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.updates[0].data).toMatchObject({ subscription_status: 'inactive', trial_credits: 0, monthly_credits: 0 })
  })

  it('subscription.deleted de una suscripción vieja no apaga la cuenta si hay otra viva', async () => {
    state.liveSubs = [{ id: 'sub_new', status: 'active' }]
    state.event = {
      id: 'evt_deleted_old',
      type: 'customer.subscription.deleted',
      data: { object: { customer: 'cus_1', status: 'canceled', metadata: {}, items: { data: [] } } },
    }
    const res = await post()
    expect(res.status).toBe(200)
    expect(state.updates).toHaveLength(0)
  })

  it('sin firma responde 400', async () => {
    const res = await POST(new Request('https://x/api/stripe/webhook', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(400)
  })
})
