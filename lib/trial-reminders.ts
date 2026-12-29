import type Stripe from 'stripe'

// Se avisa cuando faltan 48 horas o menos. La tarea corre una vez al día, así
// que el correo sale normalmente entre 24 y 48 horas antes del cobro.
export const REMINDER_WINDOW_MS = 48 * 60 * 60 * 1000

// Marca en la metadata de la suscripción de Stripe. Guarda el trial_end que ya
// se avisó: si la fecha cambia, se vuelve a avisar.
export const REMINDER_KEY = 'trial_reminder_for'

type Sub = Pick<Stripe.Subscription, 'status' | 'trial_end' | 'cancel_at_period_end' | 'cancel_at' | 'metadata'>

export function needsTrialReminder(sub: Sub, now: number): boolean {
  if (sub.status !== 'trialing' || !sub.trial_end) return false
  // Ya canceló: no habrá cobro.
  if (sub.cancel_at_period_end || (sub.cancel_at && sub.cancel_at <= sub.trial_end)) return false
  // La cuenta de Stripe puede tener suscripciones que no son de Wow Score.
  if (!sub.metadata?.company_id) return false
  if (sub.metadata[REMINDER_KEY] === String(sub.trial_end)) return false
  const left = sub.trial_end * 1000 - now
  return left > 0 && left <= REMINDER_WINDOW_MS
}

export function formatChargeDate(trialEnd: number): string {
  const date = new Date(trialEnd * 1000)
  const tz = 'America/Mexico_City'
  const day = date.toLocaleDateString('es-MX', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' })
  const time = date.toLocaleTimeString('es-MX', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return `${day}, ${time} (hora del centro de México)`
}

export function formatPrice(price: Stripe.Price): string {
  const amount = (price.unit_amount ?? 0) / 100
  const period = price.recurring?.interval === 'year' ? 'al año' : 'al mes'
  return `$${amount.toFixed(2)} ${price.currency.toUpperCase()} ${period}`
}
