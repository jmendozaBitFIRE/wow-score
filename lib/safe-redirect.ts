// Devuelve `next` solo si es una ruta interna (empieza con una sola "/").
// Bloquea redirecciones abiertas como `//evil.com`, `/\evil.com` o `@evil.com`.
export function safeNextPath(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next || typeof next !== 'string') return fallback
  if (!next.startsWith('/')) return fallback
  if (next.startsWith('//') || next.startsWith('/\\')) return fallback
  if (/[\u0000-\u001f\\]/.test(next)) return fallback
  return next
}
