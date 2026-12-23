'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { setConsent, type Consent } from '@/lib/analytics'

// Los dos botones pesan lo mismo a propósito: rechazar debe ser tan fácil como aceptar.
const buttonClass =
  'min-h-11 flex-1 rounded-xl border border-paper/60 px-4 text-sm font-bold text-paper transition-colors ' +
  'hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame'

export function CookieBanner({ current, reopened }: { current: Consent | null; reopened: boolean }) {
  const ref = useRef<HTMLElement>(null)

  // Solo si la persona lo abrió desde el pie; al entrar no se le quita el foco.
  useEffect(() => {
    if (reopened) ref.current?.focus()
  }, [reopened])

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby="cookies-title"
      className="no-print fixed inset-x-3 bottom-3 z-[210] rounded-2xl border border-white/15 bg-ink p-5 text-paper shadow-2xl outline-none sm:right-auto sm:left-4 sm:bottom-4 sm:w-[400px]"
    >
      <h2 id="cookies-title" className="font-heading text-lg font-bold">Cookies de medición</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-paper/85">
        Con tu permiso usamos Google Analytics para saber qué partes del sitio funcionan. No enviamos tu nombre, correo
        ni empresa. Si rechazas, todo sigue funcionando igual.{' '}
        <Link href="/politica-de-privacidad" className="underline underline-offset-2 hover:text-flame">
          Política de privacidad
        </Link>
      </p>
      {current && (
        <p className="mt-2 text-sm font-medium">
          Tu decisión actual: {current === 'granted' ? 'aceptadas' : 'rechazadas'}.
        </p>
      )}
      <div className="mt-4 flex gap-3">
        <button type="button" className={buttonClass} onClick={() => setConsent('denied')}>Rechazar</button>
        <button type="button" className={buttonClass} onClick={() => setConsent('granted')}>Aceptar</button>
      </div>
    </section>
  )
}
