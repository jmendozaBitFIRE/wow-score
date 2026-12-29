import { NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { sendTrialReminderEmail } from '@/lib/brevo'
import { getAppUrl } from '@/lib/app-url'
import { REMINDER_KEY, formatChargeDate, formatPrice, needsTrialReminder } from '@/lib/trial-reminders'

// Tarea diaria (vercel.json): avisa por correo a quien está por terminar su
// prueba. Stripe manda su aviso 7 días antes y la prueba dura 5.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16 || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  const now = Date.now()
  let sent = 0
  let failed = 0

  try {
    // Se pregunta a Stripe y no a la base: es quien va a cobrar y quien sabe si
    // ya se canceló.
    for await (const sub of stripe.subscriptions.list({
      status: 'trialing',
      limit: 100,
      expand: ['data.customer'],
    })) {
      if (!needsTrialReminder(sub, now)) continue

      try {
        const customer = sub.customer
        const price = sub.items.data[0]?.price
        if (typeof customer === 'string' || customer.deleted || !customer.email || !price) {
          throw new Error('la suscripción no tiene correo o precio')
        }

        await sendTrialReminderEmail({
          email: customer.email,
          name: customer.name ?? null,
          chargeDate: formatChargeDate(sub.trial_end!),
          price: formatPrice(price),
          manageUrl: `${getAppUrl()}/dashboard/subscription`,
        })
        sent++
        // Se marca después de enviar: si esto falla, es preferible repetir el
        // aviso mañana que cobrar sin haber avisado.
        await stripe.subscriptions.update(sub.id, { metadata: { [REMINDER_KEY]: String(sub.trial_end) } })
      } catch (err) {
        failed++
        console.error('[cron/trial-reminders]', sub.id, err instanceof Error ? err.message : err)
      }
    }
  } catch (err) {
    console.error('[cron/trial-reminders] Stripe no respondió:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Error interno', sent, failed }, { status: 500 })
  }

  // Con fallos responde 500 para que la tarea aparezca con error en Vercel.
  return NextResponse.json({ sent, failed }, { status: failed ? 500 : 200 })
}
