import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

function storage() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
}

const scripts: { src?: string }[] = []
const reload = vi.fn()
let analytics: typeof import('../analytics')

beforeEach(async () => {
  scripts.length = 0
  reload.mockClear()
  vi.stubGlobal('window', {
    localStorage: storage(),
    sessionStorage: storage(),
    location: { hostname: 'score.wowagency.com.mx', reload },
  })
  vi.stubGlobal('document', { cookie: '', createElement: () => ({}), head: { appendChild: (s: { src?: string }) => scripts.push(s) } })
  vi.resetModules()
  analytics = await import('../analytics')
})
afterEach(() => vi.unstubAllGlobals())

const events = () => (window.dataLayer ?? []).map((m) => (m as { event?: string }).event).filter(Boolean)

describe('consentimiento', () => {
  it('sin decisión no toca el dataLayer ni carga Tag Manager', () => {
    analytics.track('login', { method: 'email' })
    analytics.startAnalytics('GTM-X')
    expect(window.dataLayer).toBeUndefined()
    expect(scripts).toHaveLength(0)
  })

  it('al aceptar carga Tag Manager una vez y manda lo pendiente después del consentimiento', () => {
    analytics.track('sign_up_click', { button_location: 'hero' })
    analytics.setConsent('granted')
    analytics.startAnalytics('GTM-X')
    analytics.startAnalytics('GTM-X')
    expect(scripts.map((s) => s.src)).toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-X'])
    expect(Array.from(window.dataLayer![0] as ArrayLike<unknown>)).toMatchObject([
      'consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied' },
    ])
    expect(events()).toEqual(['gtm.js', 'sign_up_click'])
  })

  it('al rechazar borra lo pendiente y no guarda nada más', () => {
    analytics.track('login', { method: 'email' })
    analytics.setConsent('denied')
    analytics.track('login', { method: 'email' })
    analytics.startAnalytics('GTM-X')
    expect(window.dataLayer).toBeUndefined()
    expect(scripts).toHaveLength(0)
    expect(reload).not.toHaveBeenCalled()
  })

  it('al retirar el permiso recarga la página para apagar Tag Manager', () => {
    analytics.setConsent('granted')
    analytics.setConsent('denied')
    expect(reload).toHaveBeenCalledOnce()
    expect(window.localStorage.getItem('wow-cookies')).toBe('denied')
  })

  it('sin ID (local o preview) los eventos llegan al dataLayer pero no se carga nada', () => {
    analytics.setConsent('granted')
    analytics.startAnalytics(null)
    analytics.track('generate_lead', { form_name: 'contacto' })
    expect(events()).toEqual(['generate_lead'])
    expect(scripts).toHaveLength(0)
  })
})

describe('takeFlashEvent', () => {
  it('lee la cookie una vez y descarta valores desconocidos', async () => {
    const { takeFlashEvent } = await import('../analytics-flash')
    let jar = 'a=1; wow_evento=sign_up'
    vi.stubGlobal('document', {
      get cookie() { return jar },
      set cookie(v: string) { if (/^wow_evento=;.*Max-Age=0/.test(v)) jar = 'a=1' },
    })
    expect(takeFlashEvent()).toBe('sign_up')
    expect(takeFlashEvent()).toBeNull()
    jar = 'wow_evento=purchase'
    expect(takeFlashEvent()).toBeNull()
  })
})

describe('getGtmId', () => {
  afterEach(() => vi.unstubAllEnvs())
  it.each([
    ['production', 'GTM-WJJHW2NR', 'GTM-WJJHW2NR'],
    ['preview', 'GTM-WJJHW2NR', null],
    ['', 'GTM-WJJHW2NR', null],
    ['production', '', null],
    ['production', "x');alert(1)//", null],
  ])('VERCEL_ENV=%s, ID=%s → %s', async (env, id, expected) => {
    vi.stubEnv('VERCEL_ENV', env)
    vi.stubEnv('NEXT_PUBLIC_GTM_ID', id)
    const { getGtmId } = await import('../gtm')
    expect(getGtmId()).toBe(expected)
  })
})
