// Registro e inicio de sesión terminan en un redirect del servidor, así que el
// servidor deja una cookie de un solo uso y el navegador la borra al leerla.
// Por eso recargar la página no vuelve a contar el evento.
export const FLASH_COOKIE = 'wow_evento'
export const FLASH_EVENTS = ['sign_up', 'login'] as const
export type FlashEvent = (typeof FLASH_EVENTS)[number]

// La lee JavaScript (no httpOnly) y solo contiene el nombre del evento.
export const FLASH_COOKIE_OPTIONS = { path: '/', maxAge: 60, sameSite: 'lax' as const }

export function takeFlashEvent(): FlashEvent | null {
  const value = document.cookie.match(new RegExp(`(?:^|; )${FLASH_COOKIE}=([^;]*)`))?.[1]
  if (!value) return null
  document.cookie = `${FLASH_COOKIE}=; Max-Age=0; path=/`
  return FLASH_EVENTS.find((e) => e === value) ?? null
}
