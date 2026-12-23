import { describe, it, expect, vi } from 'vitest'
import type Stripe from 'stripe'
import { ensureStripeCustomer, findLiveSubscription, isMissingResourceError } from '../billing'

const missing = Object.assign(new Error('No such customer'), {
  type: 'StripeInvalidRequestError',
  code: 'resource_missing',
  statusCode: 404,
})

function fakeStripe(opts: {
  subs?: Array<{ id: string; status: string }>
  listError?: unknown
  retrieve?: () => Promise<unknown>
}) {
  const created: unknown[] = []
  const stripe = {
    subscriptions: {
      list: vi.fn(async () => {
        if (opts.listError) throw opts.listError
        return { data: opts.subs ?? [] }
      }),
    },
    customers: {
      retrieve: vi.fn(opts.retrieve ?? (async () => ({ id: 'cus_ok' }))),
      create: vi.fn(async (args: unknown) => {
        created.push(args)
        return { id: 'cus_new' }
      }),
    },
  }
  return { stripe: stripe as unknown as Stripe, raw: stripe, created }
}

function fakeAdmin(updateError: { message: string } | null = null) {
  const updates: Array<{ data: unknown; id: string }> = []
  const admin = {
    from: () => ({
      update: (data: unknown) => ({
        eq: (_c: string, id: string) => {
          updates.push({ data, id })
          return Promise.resolve({ error: updateError })
        },
      }),
    }),
  }
  return { admin: admin as never, updates }
}

const company = { id: 'co-1', stripe_customer_id: 'cus_old' }
const profile = { email: 'ana@empresa.com', full_name: 'Ana' }

describe('isMissingResourceError', () => {
  it('reconoce resource_missing de Stripe', () => {
    expect(isMissingResourceError(missing)).toBe(true)
    expect(isMissingResourceError(new Error('timeout'))).toBe(false)
    expect(isMissingResourceError(null)).toBe(false)
  })
})

describe('findLiveSubscription', () => {
  it('encuentra la suscripción en prueba (trialing), no solo las activas', async () => {
    const { stripe, raw } = fakeStripe({
      subs: [
        { id: 'sub_old', status: 'canceled' },
        { id: 'sub_trial', status: 'trialing' },
      ],
    })
    const sub = await findLiveSubscription(stripe, 'cus_1')
    expect(sub?.id).toBe('sub_trial')
    expect(raw.subscriptions.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'all' }))
  })

  it('devuelve null si solo hay suscripciones canceladas', async () => {
    const { stripe } = fakeStripe({ subs: [{ id: 'sub_old', status: 'canceled' }] })
    expect(await findLiveSubscription(stripe, 'cus_1')).toBeNull()
  })

  it('devuelve null si el cliente no existe en este modo de Stripe', async () => {
    const { stripe } = fakeStripe({ listError: missing })
    expect(await findLiveSubscription(stripe, 'cus_test')).toBeNull()
  })

  it('sin cliente no llama a Stripe', async () => {
    const { stripe, raw } = fakeStripe({})
    expect(await findLiveSubscription(stripe, null)).toBeNull()
    expect(raw.subscriptions.list).not.toHaveBeenCalled()
  })

  it('otros errores de Stripe se propagan', async () => {
    const { stripe } = fakeStripe({ listError: new Error('Stripe caído') })
    await expect(findLiveSubscription(stripe, 'cus_1')).rejects.toThrow('Stripe caído')
  })
})

describe('ensureStripeCustomer', () => {
  it('usa el cliente guardado si existe', async () => {
    const { stripe, created } = fakeStripe({})
    const { admin, updates } = fakeAdmin()
    expect(await ensureStripeCustomer(stripe, admin, company, profile)).toBe('cus_old')
    expect(created).toHaveLength(0)
    expect(updates).toHaveLength(0)
  })

  it('si el cliente guardado no existe en este modo, crea uno nuevo y lo guarda', async () => {
    const { stripe, created } = fakeStripe({ retrieve: async () => { throw missing } })
    const { admin, updates } = fakeAdmin()
    expect(await ensureStripeCustomer(stripe, admin, company, profile)).toBe('cus_new')
    expect(created[0]).toMatchObject({ email: 'ana@empresa.com', metadata: { company_id: 'co-1' } })
    expect(updates).toEqual([{ data: { stripe_customer_id: 'cus_new' }, id: 'co-1' }])
  })

  it('si el cliente fue borrado en Stripe, crea uno nuevo', async () => {
    const { stripe } = fakeStripe({ retrieve: async () => ({ id: 'cus_old', deleted: true }) })
    const { admin } = fakeAdmin()
    expect(await ensureStripeCustomer(stripe, admin, company, profile)).toBe('cus_new')
  })

  it('sin cliente guardado, crea uno', async () => {
    const { stripe, raw } = fakeStripe({})
    const { admin } = fakeAdmin()
    expect(await ensureStripeCustomer(stripe, admin, { id: 'co-1', stripe_customer_id: null }, profile)).toBe('cus_new')
    expect(raw.customers.retrieve).not.toHaveBeenCalled()
  })

  it('falla si no se puede guardar el cliente nuevo (el webhook no lo encontraría)', async () => {
    const { stripe } = fakeStripe({ retrieve: async () => { throw missing } })
    const { admin } = fakeAdmin({ message: 'db down' })
    await expect(ensureStripeCustomer(stripe, admin, company, profile)).rejects.toThrow('db down')
  })

  it('un error de red de Stripe no crea un cliente duplicado', async () => {
    const { stripe, created } = fakeStripe({ retrieve: async () => { throw new Error('timeout') } })
    const { admin } = fakeAdmin()
    await expect(ensureStripeCustomer(stripe, admin, company, profile)).rejects.toThrow('timeout')
    expect(created).toHaveLength(0)
  })
})
