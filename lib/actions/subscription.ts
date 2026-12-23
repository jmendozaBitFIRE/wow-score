'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe } from '@/lib/stripe'
import { findLiveSubscription } from '@/lib/billing'
import { revalidatePath } from 'next/cache'

// Devuelve el error como dato (no con throw): en producción Next.js oculta el
// mensaje de los errores lanzados en Server Actions y la persona solo vería
// un error genérico.
export type CancelResult = { ok: true; wasTrial: boolean } | { ok: false; error: string }

export async function cancelSubscriptionAction(): Promise<CancelResult> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles')
    .select('company_id, role')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'owner') {
    return { ok: false, error: 'Solo el propietario de la cuenta puede cancelar la suscripción.' }
  }

  const { data: company } = await admin
    .from('companies')
    .select('stripe_customer_id')
    .eq('id', profile.company_id)
    .single()

  try {
    // Busca cualquier suscripción viva, también la de la prueba de 5 días
    // ('trialing'). Antes solo buscaba 'active' y quien estaba en prueba no
    // podía cancelar desde la app.
    const subscription = await findLiveSubscription(stripe, company?.stripe_customer_id)

    if (!subscription) {
      return { ok: false, error: 'No encontramos una suscripción activa o en prueba para cancelar.' }
    }

    if (!subscription.cancel_at_period_end) {
      // Al final del periodo. En prueba, el periodo termina con la prueba: la
      // suscripción se cierra ese día y no se hace ningún cobro.
      await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true })
    }

    revalidatePath('/dashboard/subscription')
    revalidatePath('/dashboard/pricing')

    return { ok: true, wasTrial: subscription.status === 'trialing' }
  } catch (err) {
    console.error('[cancelSubscription] error de Stripe:', err)
    return { ok: false, error: 'No se pudo cancelar en este momento. Intenta de nuevo en unos minutos.' }
  }
}
