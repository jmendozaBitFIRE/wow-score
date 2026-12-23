import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'

// /share/ no se bloquea aquí: WhatsApp, LinkedIn y otros necesitan leerla para
// mostrar la vista previa. Esa página se excluye de Google con `noindex`.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/dashboard', '/admin', '/results/', '/api/', '/auth/'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
