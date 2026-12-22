import { describe, it, expect } from 'vitest'
import { extractAdImagePath, isPathInFolder, isSafeStoragePath } from '../storage-path'
import { matchesFileSignature, storageFileHeaders } from '../file-signature'
import { safeNextPath } from '../safe-redirect'
import { getAppUrl } from '../app-url'
import { vi } from 'vitest'

describe('extractAdImagePath', () => {
  it('saca la ruta de una URL pública o firmada', () => {
    expect(extractAdImagePath('https://x.supabase.co/storage/v1/object/public/ad-images/c/u/1-a.png')).toBe('c/u/1-a.png')
    expect(extractAdImagePath('https://x.supabase.co/storage/v1/object/sign/ad-images/c/u/1-a.png?token=t')).toBe('c/u/1-a.png')
  })
  it('decodifica %xx para que no se cuelen ".." codificados', () => {
    expect(extractAdImagePath('https://x/object/public/ad-images/c/u/%2e%2e/x.png')).toBe('c/u/../x.png')
  })
  it('devuelve null si no es del bucket', () => {
    expect(extractAdImagePath('https://evil.com/a.png')).toBeNull()
    expect(extractAdImagePath('https://x/object/public/ad-images/%E0%A4%A')).toBeNull()
  })
})

describe('isPathInFolder / isSafeStoragePath', () => {
  it('acepta rutas dentro de la carpeta', () => {
    expect(isPathInFolder('c1/u1/1-a.png', 'c1', 'u1')).toBe(true)
    expect(isPathInFolder('c1/u1/alt-1.png', 'c1')).toBe(true)
  })
  it.each([
    ['c2/u1/1-a.png'],
    ['c1/../c2/x.png'],
    ['/c1/u1/x.png'],
    ['c1//x.png'],
    ['c1\\..\\c2'],
    ['c1/'],
    ['c10/u1/x.png'],
  ])('rechaza %s', (path) => {
    expect(isPathInFolder(path, 'c1')).toBe(false)
  })
  it('rechaza caracteres de control', () => {
    expect(isSafeStoragePath('c1/u1/a\u0000.png')).toBe(false)
  })
})

describe('matchesFileSignature', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0x20)])
  it('reconoce cada formato permitido', () => {
    expect(matchesFileSignature(bytes(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg')).toBe(true)
    expect(matchesFileSignature(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), 'image/png')).toBe(true)
    expect(matchesFileSignature(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]), 'image/webp')).toBe(true)
    expect(matchesFileSignature(new TextEncoder().encode('%PDF-1.7\n...'), 'application/pdf')).toBe(true)
    expect(matchesFileSignature(bytes(0x50, 0x4b, 0x03, 0x04), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe(true)
    expect(matchesFileSignature(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), 'application/msword')).toBe(true)
    expect(matchesFileSignature(new TextEncoder().encode('Guion: ¡Hola, mamá!'), 'text/plain')).toBe(true)
    // Bloc de notas en ANSI (Latin-1): "á" = 0xE1
    expect(matchesFileSignature(new Uint8Array([0x6d, 0x61, 0x6d, 0xe1]), 'text/plain')).toBe(true)
  })
  it('rechaza contenido que no corresponde al tipo declarado', () => {
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>')
    expect(matchesFileSignature(html, 'image/png')).toBe(false)
    expect(matchesFileSignature(html, 'application/pdf')).toBe(false)
    expect(matchesFileSignature(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), 'image/jpeg')).toBe(false)
    expect(matchesFileSignature(new Uint8Array([0x41, 0x00, 0x42]), 'text/plain')).toBe(false)
    expect(matchesFileSignature(new Uint8Array([]), 'text/plain')).toBe(false)
    expect(matchesFileSignature(html, 'text/html')).toBe(false)
  })
})

describe('storageFileHeaders', () => {
  it('imágenes en línea con nosniff', () => {
    const h = storageFileHeaders('image/png', 'private')
    expect(h['X-Content-Type-Options']).toBe('nosniff')
    expect(h['Content-Disposition']).toBeUndefined()
  })
  it('lo demás se descarga', () => {
    expect(storageFileHeaders('application/pdf', 'private')['Content-Disposition']).toBe('attachment')
    expect(storageFileHeaders(undefined, 'private')['Content-Disposition']).toBe('attachment')
  })
})

describe('safeNextPath (B1)', () => {
  it.each(['/dashboard', '/reset-password', '/results/abc?x=1'])('acepta %s', (p) => {
    expect(safeNextPath(p)).toBe(p)
  })
  it.each(['@evil.com', '//evil.com', '/\\evil.com', 'https://evil.com', '', null, '/\tevil', '/a\\b'])('rechaza %s', (p) => {
    expect(safeNextPath(p as string | null)).toBe('/dashboard')
  })
})

describe('getAppUrl (M2)', () => {
  it('usa NEXT_PUBLIC_APP_URL sin diagonal final', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://score.wowagency.com.mx/')
    expect(getAppUrl()).toBe('https://score.wowagency.com.mx')
    vi.unstubAllEnvs()
  })
})
