import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown> & { company_id: string; sent_at: string | null }

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  role: 'owner',
  rows: [] as Row[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) =>
      table === 'profiles'
        ? { select: () => ({ eq: () => ({ single: async () => ({ data: { company_id: 'co-1', role: state.role } }) }) }) }
        : {
            update: (patch: { sent_at: string }) => ({
              eq: (_c: string, company: string) => ({
                is: () => ({
                  select: async () => {
                    const hit = state.rows.filter((r) => r.company_id === company && r.sent_at === null)
                    hit.forEach((r) => Object.assign(r, patch))
                    return { data: hit, error: null }
                  },
                }),
              }),
            }),
          },
  }),
}))

import { POST } from '../route'

const row = (over: Partial<Row>): Row => ({
  stripe_id: 'in_1', company_id: 'co-1', event: 'purchase', plan_key: 'wow_score_monthly', plan_name: 'WOW Score',
  value: '8.00', currency: 'USD', is_renewal: false, livemode: true, sent_at: null, ...over,
})

beforeEach(() => {
  state.user = { id: 'u1' }
  state.role = 'owner'
  state.rows = [row({}), row({ stripe_id: 'in_ajena', company_id: 'co-2' })]
})

describe('POST /api/analytics/conversions', () => {
  it('entrega el cobro una sola vez y solo el de su empresa', async () => {
    const first = await (await POST()).json()
    expect(first.conversions).toEqual([
      {
        event: 'purchase',
        params: {
          purchase_type: 'first',
          stripe_mode: 'live',
          ecommerce: {
            transaction_id: 'in_1', value: 8, currency: 'USD',
            items: [{ item_id: 'wow_score_monthly', item_name: 'WOW Score', price: 8, quantity: 1 }],
          },
        },
      },
    ])
    expect((await (await POST()).json()).conversions).toEqual([])
    expect(state.rows[1].sent_at).toBeNull()
  })

  it('quien no es propietario no consume las conversiones', async () => {
    state.role = 'member'
    expect((await (await POST()).json()).conversions).toEqual([])
    expect(state.rows[0].sent_at).toBeNull()
  })

  it('sin sesión responde 401', async () => {
    state.user = null
    expect((await POST()).status).toBe(401)
  })
})
