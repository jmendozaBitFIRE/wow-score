import type { createAdminClient } from '@/lib/supabase/admin'
import type { PlanRow } from '@/lib/plans'
import type { Conversion } from '@/lib/analytics'

type Admin = ReturnType<typeof createAdminClient>

const TABLE = 'analytics_conversions'

interface ConversionInput {
  event: 'trial_start' | 'purchase'
  // sub_... para la prueba, in_... para el cobro. Es la llave primaria: el
  // mismo cobro nunca se guarda dos veces.
  stripeId: string
  companyId: string
  plan: PlanRow | null
  livemode: boolean
  value?: number
  currency?: string
}

// La llama el webhook de Stripe. Nunca lanza: un problema de medición no debe
// hacer que Stripe reintente ni afectar los créditos de quien pagó.
export async function recordConversion(admin: Admin, c: ConversionInput): Promise<void> {
  try {
    let renewal = false
    if (c.event === 'purchase') {
      const { data, error } = await admin
        .from(TABLE)
        .select('stripe_id')
        .eq('company_id', c.companyId)
        .eq('event', 'purchase')
        .eq('livemode', c.livemode)
        .limit(1)
      if (error) throw new Error(error.message)
      renewal = (data ?? []).length > 0
    }
    const { error } = await admin.from(TABLE).upsert(
      {
        stripe_id: c.stripeId,
        company_id: c.companyId,
        event: c.event,
        plan_key: c.plan?.plan_key ?? null,
        plan_name: c.plan?.display_name ?? null,
        value: c.value ?? null,
        currency: c.currency?.toUpperCase() ?? null,
        is_renewal: renewal,
        livemode: c.livemode,
      },
      { onConflict: 'stripe_id', ignoreDuplicates: true }
    )
    if (error) throw new Error(error.message)
  } catch (err) {
    console.error('[conversions] no se pudo registrar', c.event, c.stripeId, err instanceof Error ? err.message : err)
  }
}

// Entrega las conversiones pendientes y las marca como enviadas en la misma
// operación: dos pestañas, dos dispositivos o una recarga no las repiten.
export async function claimConversions(admin: Admin, companyId: string): Promise<Conversion[]> {
  const { data, error } = await admin
    .from(TABLE)
    .update({ sent_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .is('sent_at', null)
    .select('stripe_id, event, plan_key, plan_name, value, currency, is_renewal, livemode')

  if (error) {
    console.error('[conversions] no se pudieron leer:', error.message)
    return []
  }

  return (data ?? []).map((row): Conversion => {
    const stripe_mode = row.livemode ? 'live' : 'test'
    const plan = row.plan_key ?? 'desconocido'
    if (row.event === 'trial_start') return { event: 'trial_start', params: { plan, stripe_mode } }
    const value = Number(row.value)
    return {
      event: 'purchase',
      params: {
        purchase_type: row.is_renewal ? 'renewal' : 'first',
        stripe_mode,
        ecommerce: {
          transaction_id: row.stripe_id,
          value,
          currency: row.currency,
          items: [{ item_id: plan, item_name: row.plan_name ?? plan, price: value, quantity: 1 }],
        },
      },
    }
  })
}
