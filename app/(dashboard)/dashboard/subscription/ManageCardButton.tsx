'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'

// Abre el portal de clientes de Stripe para cambiar la tarjeta o ver recibos,
// sin crear otra suscripción.
export function ManageCardButton() {
  const toast = useToast()
  const [isPending, setIsPending] = useState(false)

  async function openPortal() {
    setIsPending(true)
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error ?? 'No se pudo abrir Stripe.')
      window.location.href = data.url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo abrir Stripe.')
      setIsPending(false)
    }
  }

  return (
    <Button variant="outline" className="h-11 lg:h-8 w-full" onClick={openPortal} disabled={isPending}>
      {isPending ? 'Abriendo Stripe…' : 'Cambiar tarjeta'}
    </Button>
  )
}
