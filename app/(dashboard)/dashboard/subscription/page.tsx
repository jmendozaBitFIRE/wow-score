import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe } from '@/lib/stripe'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { CreditCard, CalendarBlank, CheckCircle, Warning, ArrowLeft, Receipt, ArrowSquareOut } from '@phosphor-icons/react/ssr'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CancelButton } from './CancelButton'
import { ManageCardButton } from './ManageCardButton'
import { getPlanNames } from '@/lib/plans'
import { isLiveSubscription, isMissingResourceError } from '@/lib/billing'
import { ProductTour } from '@/components/tour/ProductTour'

export const metadata = { title: 'Gestión de Suscripción — WowScore' }

const TOUR_STEPS = [
  { selector: '[data-tour="sub-member-info"]', title: 'Suscripción de tu empresa', description: 'Solo el propietario de la cuenta administra el plan y la facturación — contáctalo si necesitas hacer cambios.' },
  { selector: '[data-tour="sub-title"]', title: 'Gestión de suscripción', description: 'Aquí ves y administras el plan de pago de tu empresa en WowScore.' },
  { selector: '[data-tour="sub-plan-card"]', title: 'Tu plan', description: 'El plan contratado, su estado y los créditos de análisis que te quedan en este ciclo.' },
  { selector: '[data-tour="sub-payment-card"]', title: 'Método de pago', description: 'La tarjeta con la que se cobra tu suscripción.' },
  { selector: '[data-tour="sub-invoices"]', title: 'Historial de facturas', description: 'Tus cobros anteriores, con enlace al recibo de cada uno.' },
  { selector: '[data-tour="sub-view-plans"]', title: 'Cambiar de plan', description: 'Desde aquí puedes comparar planes y actualizar tu suscripción.' },
]

function formatStripeDate(timestamp: any): string {
  if (!timestamp) return 'No disponible'
  
  if (timestamp instanceof Date) {
    return timestamp.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
  }
  
  const num = Number(timestamp)
  if (!isNaN(num) && num > 0) {
    const date = new Date(num > 9999999999 ? num : num * 1000)
    if (!isNaN(date.getTime())) {
      return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
    }
  }
  
  const parsedDate = new Date(timestamp)
  if (!isNaN(parsedDate.getTime())) {
    return parsedDate.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
  }
  
  return 'No disponible'
}

export default async function SubscriptionPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // Obtener perfil y company_id del usuario
  const { data: profile } = await createAdminClient()
    .from('profiles')
    .select('company_id, role')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/login')

  // Los miembros no gestionan la suscripción — solo el owner ve facturación.
  if (profile.role !== 'owner') {
    const { data: company } = await createAdminClient()
      .from('companies')
      .select('name')
      .eq('id', profile.company_id)
      .single()

    return (
      <div data-tour="sub-member-info" className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 text-flame-text flex items-center justify-center">
          <CreditCard size={24} />
        </div>
        <h1 className="text-xl font-semibold">Perteneces a {company?.name ?? 'una compañía'}</h1>
        <p className="text-sm text-muted-foreground">
          La gestión de la suscripción y facturación está a cargo del propietario de tu empresa.
          Contáctalo si necesitas hacer cambios en el plan.
        </p>
        <Link href="/dashboard" className={cn(buttonVariants({ variant: 'outline' }), 'rounded-full')}>
          Volver al dashboard
        </Link>
        <ProductTour tourId="dashboard-subscription" steps={TOUR_STEPS} />
      </div>
    )
  }

  // Obtener datos de la empresa
  const { data: company } = await createAdminClient()
    .from('companies')
    .select('id, name, stripe_customer_id, subscription_status, subscription_plan, trial_credits, monthly_credits, trial_end')
    .eq('id', profile.company_id)
    .single()

  if (!company) redirect('/dashboard')

  const planNames = await getPlanNames(createAdminClient())

  let stripeSubscription: any = null
  let paymentMethod: any = null
  let invoices: any[] = []
  let errorMsg: string | null = null

  if (company.stripe_customer_id) {
    try {
      const subscriptions = await stripe.subscriptions.list({
        customer: company.stripe_customer_id,
        limit: 20,
        status: 'all',
        expand: ['data.default_payment_method']
      })
      
      if (subscriptions.data.length > 0) {
        // La viva (activa, en prueba, con pago pendiente) antes que una vieja cancelada.
        stripeSubscription = subscriptions.data.find(isLiveSubscription) ?? subscriptions.data[0]
        paymentMethod = stripeSubscription.default_payment_method
        
        if (!paymentMethod) {
          // Si no está adjunto a la suscripción directamente, buscar el predeterminado del cliente
          const customer = await stripe.customers.retrieve(company.stripe_customer_id, {
            expand: ['invoice_settings.default_payment_method']
          }) as any
          paymentMethod = customer.invoice_settings?.default_payment_method
        }
      }

      // Obtener el historial de facturas
      const stripeInvoices = await stripe.invoices.list({
        customer: company.stripe_customer_id,
        limit: 12
      })
      invoices = stripeInvoices.data
    } catch (err) {
      // Un cliente de otro modo de Stripe (pruebas vs. producción) no es un
      // error para la persona: simplemente no tiene suscripción en este modo.
      if (!isMissingResourceError(err)) {
        console.error('Error fetching Stripe data:', err)
        errorMsg = 'No se pudo sincronizar la información detallada desde Stripe en este momento.'
      }
    }
  }

  const hasActiveSub = (company.subscription_status === 'active' || company.subscription_status === 'trialing') && stripeSubscription

  const cancelAtPeriodEnd = stripeSubscription?.cancel_at_period_end ?? stripeSubscription?.cancelAtPeriodEnd ?? false
  const periodEnd = stripeSubscription?.current_period_end ?? 
                    stripeSubscription?.currentPeriodEnd ?? 
                    stripeSubscription?.items?.data?.[0]?.current_period_end ??
                    stripeSubscription?.trial_end ?? 
                    stripeSubscription?.trialEnd ??
                    stripeSubscription?.period_end

  // Precio de la suscripción (subscription.plan ya no viene en las versiones
  // nuevas de la API; el precio vive en items.data[0].price).
  const subPrice = stripeSubscription?.items?.data?.[0]?.price ?? stripeSubscription?.plan
  const priceCurrency = String(subPrice?.currency ?? stripeSubscription?.currency ?? 'usd').toUpperCase()
  const unitAmount = subPrice?.unit_amount ?? subPrice?.amount ?? 0
  const priceAmount = new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: priceCurrency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: unitAmount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(unitAmount / 100)
  const priceInterval = subPrice?.recurring?.interval ?? subPrice?.interval ?? 'month'
  const priceLabel = `${priceAmount} ${priceCurrency} ${priceInterval === 'year' ? 'al año' : 'al mes'}`

  let trialDaysLeft = 0
  if (company.subscription_status === 'trialing') {
    const end = company.trial_end ? new Date(company.trial_end) : (periodEnd ? new Date(periodEnd * 1000) : new Date())
    trialDaysLeft = Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    if (trialDaysLeft < 0) trialDaysLeft = 0
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      {/* Volver */}
      <div data-tour="sub-title" className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Gestión de Suscripción</h1>
        <ProductTour tourId="dashboard-subscription" steps={TOUR_STEPS} />
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-950/30 dark:bg-amber-950/10 text-sm flex gap-2 items-center">
          <Warning size={18} className="shrink-0 text-amber-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tarjeta de Resumen */}
      <div className="grid md:grid-cols-3 gap-6">
        {/* Información del Plan */}
        <div data-tour="sub-plan-card" className="md:col-span-2 rounded-xl border bg-white dark:bg-zinc-950 dark:border-zinc-800 p-6 space-y-6 flex flex-col justify-between shadow-sm">
          <div className="space-y-4">
            {company.subscription_status === 'trialing' && (
              <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 text-flame-text text-sm flex gap-3 items-start shadow-sm">
                <Warning size={20} className="shrink-0 mt-0.5" />
                {cancelAtPeriodEnd ? (
                  <p>
                    Cancelaste tu prueba: <strong>no se hará ningún cobro</strong>. Puedes usarla hasta el {formatStripeDate(periodEnd)}.
                  </p>
                ) : (
                  <p>
                    Te quedan <strong>{trialDaysLeft} {trialDaysLeft === 1 ? 'día' : 'días'}</strong> de prueba.
                    El {formatStripeDate(periodEnd)} se cobrarán <strong>{priceLabel}</strong> a tu tarjeta de forma automática
                    y cada mes después, hasta que canceles. Si cancelas antes, no pagas nada.
                    La evaluación gratis de la prueba no se acumula: si no la usas, se pierde al terminar la prueba.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <span className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider">Plan Actual</span>
                <h2 className="text-xl font-bold text-zinc-900 dark:text-white mt-1">
                  {company.subscription_plan ? planNames[company.subscription_plan] ?? company.subscription_plan : 'Sin plan activo'}
                </h2>
              </div>
              <div>
                {hasActiveSub && !cancelAtPeriodEnd ? (
                  <span className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5 border border-emerald-500/20">
                    <CheckCircle size={12} />
                    {company.subscription_status === 'trialing'
                      ? 'En prueba (cobro automático al terminar)'
                      : 'Activa (renovación automática)'}
                  </span>
                ) : hasActiveSub && cancelAtPeriodEnd ? (
                  <span className="bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5 border border-amber-500/20">
                    <Warning size={12} />
                    Cancela próximamente
                  </span>
                ) : (
                  <span className="bg-zinc-500/10 text-zinc-500 dark:text-zinc-400 text-xs font-semibold px-2.5 py-1 rounded-full">
                    Inactiva
                  </span>
                )}
              </div>
            </div>

            {hasActiveSub ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 rounded-xl bg-muted/50 border shadow-sm">
                  <div className="flex flex-col">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
                      </span>
                      {company.subscription_status === 'trialing' ? 'Crédito de Prueba' : 'Créditos Disponibles'}
                    </span>
                    <span className="text-xs text-muted-foreground mt-0.5">
                      {company.subscription_status === 'trialing' 
                        ? 'Analiza tu primer anuncio gratis' 
                        : 'Disponibles en este ciclo'}
                    </span>
                  </div>
                  <div className="text-3xl font-bold text-flame-text">
                    {company.subscription_status === 'trialing' ? company.trial_credits : company.monthly_credits}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <CalendarBlank size={16} className="text-zinc-400" />
                  <span>
                    {cancelAtPeriodEnd
                      ? `Tu plan termina el ${formatStripeDate(periodEnd)}. No habrá más cobros.`
                      : company.subscription_status === 'trialing'
                        ? `Primer cobro automático el ${formatStripeDate(periodEnd)}`
                        : `Siguiente cobro automático el ${formatStripeDate(periodEnd)}`
                    }
                  </span>
                </div>
                <div className="text-2xl font-bold text-zinc-900 dark:text-white">
                  {priceAmount}
                  <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">
                    {' '}{priceCurrency} {priceInterval === 'year' ? '/ año' : '/ mes'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  No tienes ninguna suscripción de pago activa para tu empresa ({company.name}). Puedes adquirir un plan para ampliar tus límites.
                </p>
                <div>
                  <Link
                    href="/dashboard/pricing"
                    className={cn(buttonVariants({ variant: 'default' }), 'h-11 lg:h-8 bg-flame hover:bg-flame-strong text-on-flame rounded-full px-5')}
                  >
                    Ver planes disponibles
                  </Link>
                </div>
              </div>
            )}
          </div>

          {hasActiveSub && profile.role === 'owner' && !cancelAtPeriodEnd && (
            <div className="pt-4 border-t dark:border-zinc-800">
              <CancelButton
                isTrial={company.subscription_status === 'trialing'}
                endDate={formatStripeDate(periodEnd)}
              />
            </div>
          )}
        </div>

        {/* Método de Pago */}
        <div data-tour="sub-payment-card" className="rounded-xl border bg-white dark:bg-zinc-950 dark:border-zinc-800 p-6 space-y-6 flex flex-col justify-between shadow-sm">
          <div className="space-y-4">
            <span className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider">Método de Pago</span>
            {paymentMethod && paymentMethod.card ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                    <CreditCard size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold capitalize text-zinc-900 dark:text-white">
                      {paymentMethod.card.brand} •••• {paymentMethod.card.last4}
                    </p>
                    <p className="text-xs text-zinc-500">
                      Expira {paymentMethod.card.exp_month}/{paymentMethod.card.exp_year}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No hay ningún método de pago guardado.
              </p>
            )}
          </div>
          {hasActiveSub && <ManageCardButton />}
        </div>
      </div>

      {/* Historial de Facturas */}
      <div data-tour="sub-invoices" className="rounded-xl border bg-white dark:bg-zinc-950 dark:border-zinc-800 p-6 space-y-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Receipt size={18} className="text-zinc-400" />
          <h3 className="font-bold text-lg text-zinc-900 dark:text-white">Historial de Facturas</h3>
        </div>

        {invoices.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b dark:border-zinc-800 text-zinc-400 text-xs uppercase">
                  <th className="py-3 font-semibold">Fecha</th>
                  <th className="py-3 font-semibold">Monto</th>
                  <th className="py-3 font-semibold">Estado</th>
                  <th className="py-3 font-semibold text-right">Factura</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-zinc-800">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50/50 dark:hover:bg-zinc-900/20">
                    <td className="py-3">
                      {new Date(invoice.created * 1000).toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                      })}
                    </td>
                    <td className="py-3 font-medium">
                      {new Intl.NumberFormat('es-MX', {
                        style: 'currency',
                        currency: invoice.currency,
                        maximumFractionDigits: 2
                      }).format(invoice.amount_paid / 100)}
                    </td>
                    <td className="py-3">
                      {invoice.status === 'paid' ? (
                        <span className="text-xs text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full font-semibold border border-emerald-500/20">
                          Pagado
                        </span>
                      ) : (
                        <span className="text-xs text-zinc-500 bg-zinc-500/10 px-2 py-0.5 rounded-full font-semibold">
                          {invoice.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {invoice.hosted_invoice_url ? (
                        <a
                          href={invoice.hosted_invoice_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-flame-text hover:text-ink underline font-medium"
                        >
                          Ver Recibo
                          <ArrowSquareOut size={12} />
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">
            No tienes facturas anteriores registradas.
          </p>
        )}
      </div>

      {/* Botón Ver más planes y precios */}
      <div data-tour="sub-view-plans" className="flex justify-center pt-4">
        <Link
          href="/dashboard/pricing"
          className={cn(buttonVariants({ variant: 'default' }), 'h-11 lg:h-9 bg-flame hover:bg-flame-strong text-on-flame rounded-full px-8 py-2')}
        >
          Ver plan y precio
        </Link>
      </div>
    </div>
  )
}
