import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { findPlan, isAnnualPlan, type PlanRow } from '@/lib/plans'
import { findLiveSubscription } from '@/lib/billing'
import { recordConversion } from '@/lib/conversions'

// Stripe necesita el body sin parsear para validar la firma
export const dynamic = 'force-dynamic'

type Admin = ReturnType<typeof createAdminClient>

async function updateCompanySubscription(
  admin: Admin,
  customerId: string,
  status: string,
  plan?: PlanRow | null,
  extraUpdates?: Record<string, unknown>
): Promise<string | null> {
  const update: Record<string, unknown> = { subscription_status: status, ...extraUpdates }
  if (plan) {
    update.subscription_plan = plan.plan_key
    update.max_members = plan.max_members
  }

  const { data, error } = await admin
    .from('companies')
    .update(update)
    .eq('stripe_customer_id', customerId)
    .select('id')

  if (error) {
    // Sin guardar, la persona pagaría y no tendría créditos: Stripe debe reintentar.
    throw new Error(`supabase update error: ${error.message}`)
  }
  if (!data || data.length === 0) {
    // Cliente que no es de Wow Score (la cuenta de Stripe puede tener otros) o
    // de otro modo. No es un error que se arregle reintentando.
    console.warn('[webhook] ninguna empresa con ese stripe_customer_id', { customerId })
    return null
  }
  return data[0].id
}

// Intentar desde metadata primero, luego desde el price ID registrado en plan_prices.
function resolvePlan(admin: Admin, subscription: Stripe.Subscription): Promise<PlanRow | null> {
  return findPlan(admin, {
    planKey: subscription.metadata?.plan,
    priceId: subscription.items.data[0]?.price?.id,
  })
}

function customerIdOf(customer: string | { id: string } | null | undefined): string | null {
  if (!customer) return null
  return typeof customer === 'string' ? customer : customer.id
}

function mapStatus(stripeStatus: Stripe.Subscription.Status): string {
  if (stripeStatus === 'active') return 'active'
  if (stripeStatus === 'trialing') return 'trialing'
  if (stripeStatus === 'past_due' || stripeStatus === 'unpaid') return 'past_due'
  return 'inactive'
}

async function handleEvent(admin: Admin, event: Stripe.Event): Promise<string | void> {
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription
      const customerId = customerIdOf(sub.customer)
      if (!customerId) return 'no_customer'
      const plan = await resolvePlan(admin, sub)

      const dbStatus = mapStatus(sub.status)

      const extraUpdates: Record<string, unknown> = {}
      if (sub.status === 'trialing' && sub.trial_end) {
        extraUpdates.trial_end = new Date(sub.trial_end * 1000).toISOString()
      }

      if (event.type === 'customer.subscription.created' && dbStatus === 'trialing') {
        extraUpdates.trial_credits = plan?.trial_credits ?? 1
        // La prueba se considera usada desde que empieza, aunque no se gaste el
        // crédito: así quien cancela y vuelve no recibe otra prueba gratis.
        extraUpdates.trial_used = true
      }

      const companyId = await updateCompanySubscription(admin, customerId, dbStatus, plan, extraUpdates)
      if (companyId && event.type === 'customer.subscription.created' && dbStatus === 'trialing') {
        await recordConversion(admin, {
          event: 'trial_start', stripeId: sub.id, companyId, plan, livemode: event.livemode,
        })
      }
      return
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription
      const customerId = customerIdOf(sub.customer)
      if (!customerId) return 'no_customer'
      // Si el cliente ya tiene otra suscripción viva (este aviso es de una
      // vieja que llegó tarde), no apagar la cuenta.
      if (await findLiveSubscription(stripe, customerId)) return 'other_live_subscription'
      await updateCompanySubscription(admin, customerId, 'inactive', undefined, {
        trial_credits: 0,
        monthly_credits: 0,
      })
      return
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      const customerId = customerIdOf(invoice.customer)
      if (customerId) await updateCompanySubscription(admin, customerId, 'past_due')
      return
    }

    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice
      const customerId = customerIdOf(invoice.customer)
      if (!customerId) return 'no_customer'

      // Desde la API 2025-03-31 la suscripción vive en invoice.parent; antes
      // estaba en invoice.subscription. Leer ambos para no perder el plan.
      const parentSub = invoice.parent?.subscription_details?.subscription
      const subId =
        (typeof parentSub === 'string' ? parentSub : parentSub?.id) ??
        (invoice as unknown as { subscription?: string | null }).subscription

      // Factura que no es de una suscripción: no da créditos.
      if (typeof subId !== 'string') return 'not_subscription_invoice'

      // Si Stripe falla aquí, se lanza el error y Stripe reintenta. Antes se
      // asignaban 10 créditos "por defecto" y se perdía el plan real.
      const sub = await stripe.subscriptions.retrieve(subId)

      // La factura de $0 del inicio de la prueba no asigna créditos mensuales.
      if (sub.status === 'trialing') return 'trial_invoice'

      const plan = await resolvePlan(admin, sub)
      if (!plan) console.warn('[webhook] invoice.paid sin plan conocido; se usan 10 créditos', { subId })

      // Cada cobro reinicia los créditos al número del plan (no se acumulan).
      // Lo que quedara de la prueba se pierde al empezar el periodo pagado.
      const extraUpdates: Record<string, unknown> = {
        monthly_credits: plan?.monthly_credits ?? 10,
        trial_credits: 0,
      }

      if (plan && (plan.billing_interval === 'year' || isAnnualPlan(plan.plan_key))) {
        const nextMonth = new Date()
        nextMonth.setMonth(nextMonth.getMonth() + 1)
        extraUpdates.credits_reset_at = nextMonth.toISOString()
      } else {
        extraUpdates.credits_reset_at = null
      }

      const companyId = await updateCompanySubscription(admin, customerId, 'active', undefined, extraUpdates)
      // Compra = dinero cobrado. Una factura de $0 (cupón del 100%) no cuenta.
      if (companyId && invoice.id && invoice.amount_paid > 0) {
        await recordConversion(admin, {
          event: 'purchase', stripeId: invoice.id, companyId, plan, livemode: event.livemode,
          value: invoice.amount_paid / 100, currency: invoice.currency,
        })
      }
      return
    }

    default:
      return 'ignored'
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text()
  const sig = request.headers.get('stripe-signature')

  if (!sig) {
    return NextResponse.json({ error: 'Missing stripe-signature' }, { status: 400 })
  }

  let event: Stripe.Event

  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid signature'
    return NextResponse.json({ error: message }, { status: 400 })
  }

  const admin = createAdminClient()

  // Stripe puede mandar el mismo evento más de una vez (reintentos, red). Se
  // registra su id antes de procesarlo: si ya estaba, no se vuelve a aplicar
  // (p. ej. invoice.paid no reinicia los créditos dos veces).
  const { error: claimError } = await admin
    .from('stripe_webhook_events')
    .insert({ id: event.id, type: event.type })

  if (claimError) {
    if (claimError.code === '23505') {
      return NextResponse.json({ received: true, duplicate: true })
    }
    console.error('[webhook] no se pudo registrar el evento:', claimError.message)
    return NextResponse.json({ error: 'Database unavailable' }, { status: 500 })
  }

  try {
    const note = await handleEvent(admin, event)
    return NextResponse.json(note ? { received: true, note } : { received: true })
  } catch (err) {
    console.error('[webhook] error procesando', event.type, event.id, err)
    // Liberar el evento para que el reintento de Stripe sí lo procese.
    const { error: releaseError } = await admin.from('stripe_webhook_events').delete().eq('id', event.id)
    if (releaseError) console.error('[webhook] no se pudo liberar el evento:', releaseError.message)
    return NextResponse.json({ error: 'Processing failed, retry' }, { status: 500 })
  }
}
