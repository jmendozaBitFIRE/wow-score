import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe, isStripeLiveMode } from '@/lib/stripe'
import type Stripe from 'stripe'
import { getAppUrl } from '@/lib/app-url'
import { ensureStripeCustomer, findLiveSubscription } from '@/lib/billing'
import { TRIAL_DAYS, checkoutSubmitMessage } from '@/lib/billing-copy'

const ALREADY_SUBSCRIBED_ERROR =
  'Ya tienes una suscripción activa o en prueba. Puedes verla o cancelarla en Mi suscripción.'


export async function POST(request: Request) {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => null)
  const plan = (body as { plan?: unknown } | null)?.plan

  if (typeof plan !== 'string' || !/^[a-z0-9_]{2,60}$/.test(plan)) {
    return NextResponse.json({ error: 'Invalid plan' }, { status: 400 })
  }

  // Leer el stripe_price_id desde plan_prices para que los cambios del admin
  // se reflejen en el checkout sin redeployar.
  const { data: planPrice } = await createAdminClient()
    .from('plan_prices')
    .select('stripe_price_id')
    .eq('plan_key', plan)
    .eq('is_active', true)
    .eq('livemode', isStripeLiveMode())
    .maybeSingle()

  if (!planPrice?.stripe_price_id) {
    return NextResponse.json({ error: 'Plan not available' }, { status: 400 })
  }

  const priceId = planPrice.stripe_price_id

  // Obtener el perfil y la company del usuario autenticado
  const { data: profile, error: profileError } = await createAdminClient()
    .from('profiles')
    .select('company_id, email, full_name')
    .eq('id', user.id)
    .single()

  if (profileError || !profile) {
    return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
  }

  const admin = createAdminClient()
  const { data: company, error: companyError } = await admin
    .from('companies')
    .select('id, stripe_customer_id, trial_used')
    .eq('id', profile.company_id)
    .single()

  if (companyError || !company) {
    return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  }

  let customerId: string
  try {
    // Si el stripe_customer_id guardado no existe en el modo actual de Stripe
    // (p. ej. se creó con llaves de prueba), se crea un cliente nuevo.
    customerId = await ensureStripeCustomer(stripe, admin, company, profile)

    // Una sola suscripción por empresa. Se pregunta a Stripe (la fuente real)
    // y no solo a la base, porque el webhook puede ir atrasado unos segundos.
    if (await findLiveSubscription(stripe, customerId)) {
      return NextResponse.json({ error: ALREADY_SUBSCRIBED_ERROR }, { status: 409 })
    }

    // Cerrar checkouts que hayan quedado abiertos (otra pestaña, doble clic):
    // así no se pueden completar dos y terminar con dos suscripciones.
    const open = await stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 10 })
    for (const s of open.data) {
      await stripe.checkout.sessions.expire(s.id).catch((err) =>
        console.warn('[checkout] no se pudo expirar la sesión abierta', s.id, err)
      )
    }
  } catch (err) {
    console.error('[checkout] error preparando el cliente de Stripe:', err)
    return NextResponse.json({ error: 'No se pudo iniciar el pago. Intenta de nuevo.' }, { status: 502 })
  }

  const baseUrl = getAppUrl()
  const withTrial = !company.trial_used

  const sessionConfig: Stripe.Checkout.SessionCreateParams = {
    customer: customerId,
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    // Pedir tarjeta siempre, también en la prueba: así el cobro del día 5 es automático.
    payment_method_collection: 'always',
    subscription_data: {
      metadata: { plan, company_id: company.id },
    },
    custom_text: {
      submit: { message: checkoutSubmitMessage(withTrial) },
    },
    success_url: `${baseUrl}/dashboard/pricing?subscribed=true`,
    cancel_url: `${baseUrl}/dashboard/pricing`,
  }

  // Si no ha usado su prueba, damos 5 días de prueba
  if (withTrial) {
    sessionConfig.subscription_data!.trial_period_days = TRIAL_DAYS
    // Si por algún motivo no quedó tarjeta, la suscripción se cancela al final
    // de la prueba en vez de quedar como "pago pendiente".
    sessionConfig.subscription_data!.trial_settings = {
      end_behavior: { missing_payment_method: 'cancel' },
    }
  }

  try {
    const session = await stripe.checkout.sessions.create(sessionConfig)
    return NextResponse.json({ url: session.url })
  } catch (err) {
    console.error('[checkout] error creando la sesión:', err)
    return NextResponse.json({ error: 'No se pudo iniciar el pago. Intenta de nuevo.' }, { status: 502 })
  }
}
