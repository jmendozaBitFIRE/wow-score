import type Stripe from 'stripe'
import type { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

// Estados de Stripe en los que la suscripción sigue viva (cobra o va a cobrar).
// Con cualquiera de estos no se debe abrir otro checkout, y el botón de
// cancelar debe funcionar (incluida la prueba de 5 días: 'trialing').
export const LIVE_SUBSCRIPTION_STATUSES: ReadonlyArray<Stripe.Subscription.Status> = [
  'active',
  'trialing',
  'past_due',
  'unpaid',
]

export function isLiveSubscription(sub: Pick<Stripe.Subscription, 'status'>): boolean {
  return LIVE_SUBSCRIPTION_STATUSES.includes(sub.status)
}

// ¿El error de Stripe significa "ese objeto no existe en este modo"? Pasa con
// un stripe_customer_id creado con llaves de prueba cuando ya se usan las de
// producción (o al revés), o con un cliente borrado en el panel de Stripe.
export function isMissingResourceError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: unknown; statusCode?: unknown; type?: unknown }
  return e.code === 'resource_missing' || (e.type === 'StripeInvalidRequestError' && e.statusCode === 404)
}

// Devuelve la suscripción viva más reciente del cliente, o null. Si el cliente
// no existe en el modo actual de Stripe, también devuelve null.
export async function findLiveSubscription(
  stripe: Stripe,
  customerId: string | null | undefined
): Promise<Stripe.Subscription | null> {
  if (!customerId) return null
  try {
    const list = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 })
    return list.data.find(isLiveSubscription) ?? null
  } catch (err) {
    if (isMissingResourceError(err)) return null
    throw err
  }
}

interface CompanyForCustomer {
  id: string
  stripe_customer_id: string | null
}

interface ProfileForCustomer {
  email: string
  full_name: string | null
}

// Devuelve un cliente de Stripe válido para la empresa. Si el guardado no
// existe en el modo actual (o fue borrado), crea uno nuevo y lo guarda.
export async function ensureStripeCustomer(
  stripe: Stripe,
  admin: Admin,
  company: CompanyForCustomer,
  profile: ProfileForCustomer
): Promise<string> {
  const saved = company.stripe_customer_id
  if (saved) {
    try {
      const customer = await stripe.customers.retrieve(saved)
      if (!('deleted' in customer && customer.deleted)) return saved
    } catch (err) {
      if (!isMissingResourceError(err)) throw err
    }
    console.warn('[billing] stripe_customer_id no existe en este modo de Stripe; se crea uno nuevo', {
      company_id: company.id,
    })
  }

  const customer = await stripe.customers.create({
    email: profile.email,
    name: profile.full_name ?? undefined,
    metadata: { company_id: company.id },
    // Idioma de los recibos y facturas que manda Stripe.
    preferred_locales: ['es-419', 'es'],
  })

  const { error } = await admin
    .from('companies')
    .update({ stripe_customer_id: customer.id })
    .eq('id', company.id)

  // Sin esto, el webhook no podría encontrar a la empresa por su cliente.
  if (error) throw new Error(`No se pudo guardar el cliente de Stripe: ${error.message}`)

  return customer.id
}
