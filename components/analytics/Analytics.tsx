'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { getConsent, isSettingsOpen, startAnalytics, subscribeAnalytics, track } from '@/lib/analytics'
import { takeFlashEvent } from '@/lib/analytics-flash'
import { CookieBanner } from './CookieBanner'

// undefined en el servidor: el aviso no sale en el HTML, así quien ya decidió
// no lo ve parpadear.
export function useConsent() {
  return useSyncExternalStore(subscribeAnalytics, getConsent, () => undefined)
}

export function Analytics({ gtmId }: { gtmId: string | null }) {
  const consent = useConsent()
  const settingsOpen = useSyncExternalStore(subscribeAnalytics, isSettingsOpen, () => false)
  const pathname = usePathname()

  useEffect(() => {
    if (consent === 'granted') startAnalytics(gtmId)
  }, [consent, gtmId])

  // Registro e inicio de sesión: el servidor deja la cookie y cambia de página.
  useEffect(() => {
    const event = takeFlashEvent()
    if (event) track(event, { method: 'email' })
  }, [pathname])

  if (consent !== null && !settingsOpen) return null
  if (consent === undefined) return null
  return <CookieBanner current={consent} reopened={settingsOpen} />
}
