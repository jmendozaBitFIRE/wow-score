// ID de Tag Manager solo en el deployment de producción de Vercel. En local
// (incluido `npm start`) y en los previews devuelve null y nada se carga.
export function getGtmId(): string | null {
  if (process.env.VERCEL_ENV !== 'production') return null
  const id = process.env.NEXT_PUBLIC_GTM_ID?.trim() ?? ''
  return /^GTM-[A-Z0-9]+$/.test(id) ? id : null
}
