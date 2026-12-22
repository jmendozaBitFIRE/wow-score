// Utilidades para rutas del bucket `ad-images`. Formato de una ruta:
// `{company_id}/{user_id}/{timestamp}-{nombre}`.

// Saca la ruta del archivo de una URL de Supabase Storage
// (`.../object/public/ad-images/<ruta>` o `.../object/sign/ad-images/<ruta>?token=...`).
export function extractAdImagePath(imageUrl: string): string | null {
  const match = imageUrl.match(/\/object\/(?:public|sign)\/ad-images\/([^?#]+)/)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

// Una ruta segura no puede salirse de su carpeta ni traer trucos de formato.
export function isSafeStoragePath(path: string): boolean {
  if (!path || path.startsWith('/')) return false
  if (path.includes('..') || path.includes('//') || path.includes('\\')) return false
  if (/[\u0000-\u001f]/.test(path)) return false
  return true
}

// La ruta pertenece a la carpeta indicada (p. ej. `${companyId}/` o
// `${companyId}/${userId}/`) y es segura.
export function isPathInFolder(path: string, ...folders: string[]): boolean {
  if (!isSafeStoragePath(path)) return false
  const prefix = folders.map((f) => `${f}/`).join('')
  return path.startsWith(prefix) && path.length > prefix.length
}
