// Medición en el navegador: decisión de cookies, dataLayer y carga de Google
// Tag Manager. Reglas:
// - Sin "Aceptar" no se carga Tag Manager ni se manda nada.
// - Los eventos nunca llevan nombre, correo ni empresa.
// - No se instala gtag.js: la etiqueta de Google vive dentro de Tag Manager.
// Los eventos y sus parámetros están documentados en docs/analytics.md.

export type Consent = 'granted' | 'denied'

export type SignUpLocation =
  | 'header' | 'header_mobile' | 'hero' | 'como_funciona' | 'ventajas' | 'precios' | 'footer' | 'login'

interface Ecommerce {
  currency: string
  value: number
  transaction_id?: string
  items: Array<{ item_id: string; item_name: string; price: number; quantity: number }>
}

type StripeMode = 'live' | 'test'

// Lista cerrada de eventos y parámetros: agregar un dato personal por
// accidente no compila.
export interface AnalyticsEvents {
  whatsapp_click: { button_location: 'floating' }
  sign_up_click: { button_location: SignUpLocation }
  sign_up: { method: 'email' }
  login: { method: 'email' }
  first_evaluation: { medio: string; objetivo: string }
  evaluation_completed: { medio: string; objetivo: string }
  begin_checkout: { with_trial: boolean; ecommerce: Ecommerce }
  trial_start: { plan: string; stripe_mode: StripeMode }
  purchase: { purchase_type: 'first' | 'renewal'; stripe_mode: StripeMode; ecommerce: Ecommerce }
  generate_lead: { form_name: 'contacto' }
}

export type Conversion = {
  [E in 'trial_start' | 'purchase']: { event: E; params: AnalyticsEvents[E] }
}['trial_start' | 'purchase']

declare global {
  interface Window {
    dataLayer?: unknown[]
  }
}

const CONSENT_KEY = 'wow-cookies'
const MAX_PENDING = 50

let consent: Consent | null | undefined // undefined = aún no se lee localStorage
let settingsOpen = false
let consentSent = false
let gtmLoaded = false
// Eventos ocurridos antes de decidir. Solo viven en memoria: se mandan si la
// persona acepta y se borran si rechaza.
let pending: Record<string, unknown>[] = []
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((l) => l())

export function subscribeAnalytics(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getConsent(): Consent | null {
  if (consent === undefined) {
    let saved: string | null = null
    try {
      saved = window.localStorage.getItem(CONSENT_KEY)
    } catch {
      // Sin acceso a localStorage: se pregunta en cada carga.
    }
    consent = saved === 'granted' || saved === 'denied' ? saved : null
  }
  return consent
}

export const isSettingsOpen = () => settingsOpen

export function openCookieSettings() {
  settingsOpen = true
  notify()
}

export function setConsent(next: Consent) {
  const previous = getConsent()
  consent = next
  settingsOpen = false
  try {
    window.localStorage.setItem(CONSENT_KEY, next)
  } catch {
    // Vale solo para esta carga de la página.
  }
  if (next === 'denied') {
    pending = []
    if (previous === 'granted') {
      // Se arrepintió: borrar las cookies de Analytics y recargar, que es la
      // única forma de apagar un Tag Manager que ya se cargó.
      deleteAnalyticsCookies()
      window.location.reload()
      return
    }
  }
  notify()
}

function deleteAnalyticsCookies() {
  const labels = window.location.hostname.split('.')
  const domains = labels.map((_, i) => `; domain=.${labels.slice(i).join('.')}`)
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim()
    if (!/^_ga(_|$)/.test(name)) continue
    for (const domain of ['', ...domains]) document.cookie = `${name}=; Max-Age=0; path=/${domain}`
  }
}

function dataLayer(): unknown[] {
  window.dataLayer = window.dataLayer ?? []
  if (!consentSent) {
    consentSent = true
    // Google exige que los comandos de consentimiento sean un objeto
    // `arguments`, no un arreglo. Solo se aceptan cookies de medición.
    const layer = window.dataLayer
    const gtag: (...args: unknown[]) => void = function () {
      // eslint-disable-next-line prefer-rest-params
      layer.push(arguments)
    }
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
  }
  return window.dataLayer
}

function push(message: Record<string, unknown>) {
  // Limpia el ecommerce anterior: Tag Manager lo mezcla entre eventos.
  if ('ecommerce' in message) dataLayer().push({ ecommerce: null })
  dataLayer().push(message)
}

// Se llama solo con la decisión en "granted". Sin gtmId (local y previews) los
// eventos llegan al dataLayer, para poder probarlos, pero nada sale a Google.
export function startAnalytics(gtmId: string | null) {
  if (getConsent() !== 'granted') return
  if (gtmId && !gtmLoaded) {
    gtmLoaded = true
    dataLayer().push({ 'gtm.start': Date.now(), event: 'gtm.js' })
    const script = document.createElement('script')
    script.async = true
    script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`
    document.head.appendChild(script)
  }
  const held = pending
  pending = []
  held.forEach(push)
}

export function track<E extends keyof AnalyticsEvents>(event: E, params: AnalyticsEvents[E]) {
  const decision = getConsent()
  if (decision === 'denied') return
  const message = { event, ...params }
  if (decision === 'granted') push(message)
  else if (pending.length < MAX_PENDING) pending.push(message)
}

// ── Aviso de "viene un cobro o una prueba" ───────────────────────────────────
// El webhook de Stripe puede tardar unos segundos. Esta marca le dice al panel
// que insista un poco al volver de Stripe. Vive en la pestaña.
const AWAITING_KEY = 'wow-awaiting-conversion'

export function expectConversion() {
  try {
    window.sessionStorage.setItem(AWAITING_KEY, '1')
  } catch {
    // Sin sessionStorage: se registra en la siguiente visita al panel.
  }
}

export function isConversionExpected(): boolean {
  try {
    return window.sessionStorage.getItem(AWAITING_KEY) === '1'
  } catch {
    return false
  }
}

export function clearExpectedConversion() {
  try {
    window.sessionStorage.removeItem(AWAITING_KEY)
  } catch {
    // Nada que limpiar.
  }
}
