'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { cancelSubscriptionAction } from '@/lib/actions/subscription'
import { Button } from '@/components/ui/button'
import { Warning } from '@phosphor-icons/react'
import { useToast } from '@/components/ui/toast'

export function CancelButton({ isTrial, endDate }: { isTrial: boolean; endDate: string }) {
  const toast = useToast()
  const [isPending, setIsPending] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const router = useRouter()

  async function handleCancel() {
    setIsPending(true)
    try {
      const result = await cancelSubscriptionAction()
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(
        result.wasTrial
          ? `Prueba cancelada. No se hará ningún cobro. Puedes seguir usando Wow Score hasta el ${endDate}.`
          : `Suscripción cancelada. No habrá más cobros y tu plan sigue activo hasta el ${endDate}.`
      )
      setShowConfirm(false)
      router.refresh()
    } catch {
      toast.error('Ocurrió un error al cancelar. Intenta de nuevo.')
    } finally {
      setIsPending(false)
    }
  }

  if (showConfirm) {
    return (
      <div className="p-4 rounded-xl border border-red-200 bg-red-50 dark:border-red-950/30 dark:bg-red-950/10 space-y-3">
        <div className="flex items-center gap-2 text-red-800 dark:text-red-400">
          <Warning size={18} />
          <span className="font-semibold text-sm">¿Confirmar cancelación?</span>
        </div>
        <p className="text-xs text-red-700/80 dark:text-red-400/80">
          {isTrial
            ? `No se hará ningún cobro a tu tarjeta. Puedes seguir usando tu prueba hasta el ${endDate}; después tu cuenta queda sin plan.`
            : `No habrá más cobros. Tu plan y tus evaluaciones siguen activos hasta el ${endDate}; después tu cuenta queda sin plan.`}
        </p>
        <div className="flex gap-2">
          <Button
            variant="destructive"
            size="sm"
            className="h-11 lg:h-7"
            onClick={handleCancel}
            disabled={isPending}
          >
            {isPending ? 'Cancelando…' : isTrial ? 'Sí, cancelar mi prueba' : 'Sí, cancelar suscripción'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-11 lg:h-7"
            onClick={() => setShowConfirm(false)}
            disabled={isPending}
          >
            Atrás
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Button
      variant="outline"
      className="h-11 lg:h-8 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-red-950/30 dark:hover:bg-red-950/20"
      onClick={() => setShowConfirm(true)}
    >
      {isTrial ? 'Cancelar prueba (sin cobro)' : 'Cancelar suscripción'}
    </Button>
  )
}
