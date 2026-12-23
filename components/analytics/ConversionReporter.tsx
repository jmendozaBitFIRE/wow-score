'use client'

import { useEffect } from 'react'
import { clearExpectedConversion, isConversionExpected, track, type Conversion } from '@/lib/analytics'
import { useConsent } from './Analytics'

// Al volver de Stripe el webhook puede tardar: se insiste unos segundos.
const RETRY_DELAYS_MS = [0, 3_000, 7_000, 15_000]

async function claim(): Promise<Conversion[]> {
  try {
    const res = await fetch('/api/analytics/conversions', { method: 'POST' })
    if (!res.ok) return []
    return ((await res.json()) as { conversions?: Conversion[] }).conversions ?? []
  } catch {
    return []
  }
}

// Manda trial_start y purchase cuando Stripe ya los confirmó. Un cobro que
// ocurrió sin la persona presente (fin de la prueba, renovación) se manda la
// siguiente vez que abre el panel. Sin permiso de cookies ni siquiera pregunta.
export function ConversionReporter() {
  const consent = useConsent()

  useEffect(() => {
    if (consent !== 'granted') return
    let cancelled = false

    async function report() {
      const delays = isConversionExpected() ? RETRY_DELAYS_MS : [0]
      for (const delay of delays) {
        if (delay) await new Promise((r) => setTimeout(r, delay))
        if (cancelled) return
        // Lo que ya se reclamó se manda aunque el componente se desmonte: el
        // servidor no lo vuelve a entregar.
        const conversions = await claim()
        for (const c of conversions) {
          if (c.event === 'purchase') track('purchase', c.params)
          else track('trial_start', c.params)
        }
        if (conversions.length > 0) break
      }
      clearExpectedConversion()
    }

    void report()
    return () => {
      cancelled = true
    }
  }, [consent])

  return null
}
