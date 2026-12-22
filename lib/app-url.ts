// URL pública de la app para enlaces que salen del sitio (correos de Supabase
// Auth, retorno de Stripe). Siempre sale de NEXT_PUBLIC_APP_URL, nunca de las
// cabeceras de la petición: un atacante controla `Origin`/`Host` y podría hacer
// que el enlace de recuperación de contraseña de otra persona apunte a su dominio.
export function getAppUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim() || 'http://localhost:3000'
  return raw.replace(/\/+$/, '')
}
