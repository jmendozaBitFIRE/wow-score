import { describe, it, expect, beforeEach, vi } from 'vitest'

const state = vi.hoisted(() => ({
  user: { id: 'user-1' } as { id: string } | null,
  role: 'owner',
  customerId: 'cus_1' as string | null,
  subs: [] as Array<{ id: string; status: string; cancel_at_period_end: boolean }>,
  updated: [] as Array<{ id: string; args: unknown }>,
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () =>
            table === 'profiles'
              ? { data: { company_id: 'co-1', role: state.role } }
              : { data: { stripe_customer_id: state.customerId } },
        }),
      }),
    }),
  }),
}))

vi.mock('@/lib/stripe', () => ({
  stripe: {
    subscriptions: {
      list: async () => ({ data: state.subs }),
      update: async (id: string, args: unknown) => {
        state.updated.push({ id, args })
        return {}
      },
    },
  },
}))

import { cancelSubscriptionAction } from '../subscription'

beforeEach(() => {
  state.user = { id: 'user-1' }
  state.role = 'owner'
  state.customerId = 'cus_1'
  state.subs = []
  state.updated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('cancelSubscriptionAction', () => {
  it('cancela durante la prueba de 5 días (trialing), sin cobro', async () => {
    state.subs = [{ id: 'sub_trial', status: 'trialing', cancel_at_period_end: false }]
    const result = await cancelSubscriptionAction()
    expect(result).toEqual({ ok: true, wasTrial: true })
    expect(state.updated).toEqual([{ id: 'sub_trial', args: { cancel_at_period_end: true } }])
  })

  it('cancela una suscripción activa al final del periodo', async () => {
    state.subs = [{ id: 'sub_1', status: 'active', cancel_at_period_end: false }]
    expect(await cancelSubscriptionAction()).toEqual({ ok: true, wasTrial: false })
    expect(state.updated[0].id).toBe('sub_1')
  })

  it('si ya estaba cancelada, no la vuelve a actualizar', async () => {
    state.subs = [{ id: 'sub_1', status: 'trialing', cancel_at_period_end: true }]
    expect((await cancelSubscriptionAction()).ok).toBe(true)
    expect(state.updated).toHaveLength(0)
  })

  it('sin suscripción viva devuelve un mensaje claro', async () => {
    state.subs = [{ id: 'sub_old', status: 'canceled', cancel_at_period_end: false }]
    const result = await cancelSubscriptionAction()
    expect(result.ok).toBe(false)
  })

  it('sin cliente de Stripe devuelve un mensaje claro', async () => {
    state.customerId = null
    expect((await cancelSubscriptionAction()).ok).toBe(false)
  })

  it('un miembro que no es propietario no puede cancelar', async () => {
    state.role = 'member'
    state.subs = [{ id: 'sub_1', status: 'active', cancel_at_period_end: false }]
    expect((await cancelSubscriptionAction()).ok).toBe(false)
    expect(state.updated).toHaveLength(0)
  })
})
