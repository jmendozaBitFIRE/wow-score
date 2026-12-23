import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildVisibilityOrFilter } from '@/lib/visibility'
import { getPlanNames } from '@/lib/plans'
import { getScriptExtension } from '@/lib/extract-text'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Plus, ArrowRight, ClockCounterClockwise, Sparkle, ImageBroken, FileText } from '@phosphor-icons/react/ssr'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ProductTour } from '@/components/tour/ProductTour'

const TOUR_STEPS = [
  { selector: '[data-tour="home-welcome"]', title: 'Tu panel de control', description: 'Aquí ves un resumen rápido de tu cuenta: tu plan actual y tus análisis más recientes.' },
  { selector: '[data-tour="home-cta-analyze"]', title: 'Analiza una pieza nueva', description: 'El punto de partida para evaluar un anuncio: sube una imagen o un guion y obtén su WOW Score.' },
  { selector: '[data-tour="home-plan-card"]', title: 'Tu plan actual', description: 'Aquí ves el estado de tu suscripción. Desde "Gestionar plan" puedes ver facturas, cambiar de plan o cancelar.' },
  { selector: '[data-tour="home-recent"]', title: 'Análisis recientes', description: 'Tus últimos resultados. Haz clic en cualquiera para ver el detalle completo, o en "Ver todo" para el historial.' },
]

export const metadata = { title: 'Dashboard — WowScore' }

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { confirmado } = await searchParams
  const justConfirmed = confirmado === '1'

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const admin = createAdminClient()

  const { data: profile } = await admin
    .from('profiles')
    .select('company_id, full_name')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/login')

  const { data: company } = await admin
    .from('companies')
    .select('subscription_plan, subscription_status, trial_used')
    .eq('id', profile.company_id)
    .single()

  const hasPlan = company?.subscription_status === 'active' || company?.subscription_status === 'trialing'
  const planNames = await getPlanNames(admin)
  const orFilter = await buildVisibilityOrFilter(admin, user.id)

  const { data: evaluations } = await admin
    .from('evaluations')
    .select(`
      id,
      image_url,
      medio,
      objetivo,
      score_overall,
      created_at
    `)
    .eq('company_id', profile.company_id)
    .or(orFilter)
    .order('created_at', { ascending: false })
    .limit(3)

  const evaluationsWithImages = (evaluations ?? []).map((ev) => {
    try {
      const filePath = new URL(ev.image_url).pathname.split('/ad-images/')[1]
      return { ...ev, signedUrl: `/api/image?path=${encodeURIComponent(filePath)}` }
    } catch {
      return { ...ev, signedUrl: null }
    }
  })

  const stats = [
    { label: 'Evaluaciones totales', value: '12', icon: ClockCounterClockwise },
    { label: 'Promedio WOW Score', value: '78', icon: Sparkle },
  ]

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div data-tour="home-welcome" className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">¡Hola, {profile.full_name.split(' ')[0]}!</h1>
          <p className="text-zinc-500 dark:text-zinc-400 mt-1">
            Bienvenido de nuevo a tu panel de control de WowScore.
          </p>
        </div>
        <ProductTour tourId="dashboard-home" steps={TOUR_STEPS} />
      </div>

      {justConfirmed && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-200 p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="font-semibold">¡Tu correo quedó confirmado! Ya estás dentro de Wow Score.</p>
            <p className="text-sm opacity-90 mt-0.5">
              {hasPlan
                ? 'Ya puedes analizar tu próxima pieza.'
                : company?.trial_used
                  ? 'Para analizar tus piezas, activa tu plan.'
                  : 'Para analizar tu primera pieza, empieza tu prueba de 5 días con 1 evaluación gratis. Hoy no se te cobra nada.'}
            </p>
          </div>
          <Link
            href={hasPlan ? '/dashboard/upload' : '/dashboard/pricing'}
            className={cn(buttonVariants(), 'h-11 lg:h-9 rounded-full px-5 bg-flame hover:bg-flame-strong text-on-flame shrink-0')}
          >
            {hasPlan ? 'Nuevo análisis' : company?.trial_used ? 'Ver plan' : 'Empezar prueba gratis'}
          </Link>
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div
          data-tour="home-cta-analyze"
          className="col-span-1 md:col-span-2 relative overflow-hidden rounded-2xl p-6 sm:p-8 text-on-flame shadow-lg shadow-flame/20"
          style={{ background: 'var(--gradient-brand)' }}
        >
          <div className="relative z-10 space-y-4">
            <h2 className="text-2xl font-bold">Analiza tu próxima pieza</h2>
            <p className="text-on-flame max-w-sm">
              Sube una imagen publicitaria y obtén un análisis detallado basado en la fórmula WOW Score en segundos.
            </p>
            <Link href="/dashboard/upload" className={cn(buttonVariants(), 'h-11 lg:h-8 bg-white text-flame-text hover:bg-ink hover:text-white [a]:hover:bg-ink rounded-full px-6 flex items-center gap-2 shadow-sm transition-colors')}>
              <Plus size={18} />
              Nuevo análisis
            </Link>
          </div>
          <div className="absolute top-0 right-0 p-8 opacity-15 transform translate-x-1/4 -translate-y-1/4">
             <Sparkle size={160} />
          </div>
        </div>

        <div data-tour="home-plan-card" className="rounded-2xl border bg-white dark:bg-zinc-950 dark:border-zinc-800 p-6 flex flex-col justify-between shadow-sm">
          <div>
             <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">Plan Actual</h3>
             <p className="text-sm text-zinc-500 mt-1">
               {company?.subscription_status === 'active' && company?.subscription_plan
                 ? `${planNames[company.subscription_plan] ?? company.subscription_plan} · Activo`
                 : company?.subscription_status === 'trialing'
                 ? 'Periodo de prueba'
                 : company?.subscription_status === 'past_due'
                 ? 'Pago pendiente'
                 : 'Sin plan activo'}
             </p>
          </div>
          <div className="mt-4">
            <Link href="/dashboard/subscription" className={cn(buttonVariants({ variant: 'outline' }), 'h-11 lg:h-8 w-full rounded-full flex items-center justify-center gap-2 hover:border-flame hover:text-flame-text')}>
              Gestionar plan
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div data-tour="home-recent" className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-semibold">Análisis recientes</h3>
          <Link href="/dashboard/history" className={cn(buttonVariants({ variant: 'ghost' }), 'text-flame-text hover:text-ink hover:bg-flame/10 flex items-center gap-1 text-sm')}>
            Ver todo
            <ArrowRight size={14} />
          </Link>
        </div>

        {evaluationsWithImages.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {evaluationsWithImages.map((ev) => (
              <Link
                key={ev.id}
                href={`/results/${ev.id}`}
                className="group block rounded-xl border bg-white dark:bg-zinc-950 dark:border-zinc-800 overflow-hidden hover:shadow-lg transition"
              >
                <div className="relative aspect-video bg-muted overflow-hidden">
                  {ev.signedUrl && getScriptExtension(ev.image_url) !== null ? (
                    <div className="h-full w-full flex items-center justify-center text-muted-foreground">
                      <FileText size={28} />
                    </div>
                  ) : ev.signedUrl ? (
                    <Image
                      src={ev.signedUrl}
                      alt={ev.medio}
                      fill
                      className="object-cover group-hover:scale-105 transition-transform duration-500"
                      unoptimized
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-muted-foreground">
                      <ImageBroken size={28} />
                    </div>
                  )}
                  <div className="absolute top-2 right-2 bg-white/90 dark:bg-black/90 backdrop-blur-sm rounded-lg px-2 py-1 flex items-center gap-1.5 shadow-sm border border-flame/20">
                    <span className="text-sm font-bold text-flame-text">{ev.score_overall}</span>
                    <span className="text-[10px] font-medium text-zinc-500 uppercase">WOW</span>
                  </div>
                </div>
                <div className="p-4">
                  <p className="text-sm font-semibold truncate uppercase tracking-wide text-zinc-900 dark:text-zinc-100">
                    {ev.medio} · {ev.objetivo}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">
                    {new Date(ev.created_at).toLocaleDateString('es-MX', {
                      day: '2-digit', month: 'short'
                    })}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed p-12 text-center space-y-3 bg-zinc-50/50 dark:bg-zinc-900/20">
            <ClockCounterClockwise className="mx-auto text-zinc-300 dark:text-zinc-700" size={40} />
            <p className="text-zinc-500 dark:text-zinc-400">Aún no has realizado ningún análisis.</p>
            <Link href="/dashboard/upload" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'rounded-full border-flame/40 text-flame-text hover:bg-flame/10')}>
              Empezar ahora
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
