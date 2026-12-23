// Validación del contenido real de un archivo subido ("magic bytes"). El tipo
// que manda el navegador (`file.type`) se puede falsificar, así que se
// comprueba que los primeros bytes correspondan al formato declarado.

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false
  return signature.every((b, i) => bytes[offset + i] === b)
}

function looksLikeText(bytes: Uint8Array): boolean {
  // Texto plano: sin bytes nulos en los primeros 8 KB. No se exige UTF-8
  // porque Bloc de notas puede guardar en ANSI (Latin-1) con acentos.
  return !bytes.subarray(0, 8192).includes(0)
}

export function matchesFileSignature(bytes: Uint8Array, mimeType: string): boolean {
  switch (mimeType) {
    case 'image/jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff])
    case 'image/png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case 'image/webp':
      // RIFF????WEBP
      return startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
    case 'application/pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) // %PDF-
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) // ZIP (PK..)
    case 'application/msword':
      return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) // OLE2
    case 'text/plain':
      return bytes.length > 0 && looksLikeText(bytes)
    default:
      return false
  }
}

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

// Cabeceras para servir un archivo del bucket: solo las imágenes se muestran
// en línea; lo demás se descarga. `nosniff` evita que el navegador "adivine"
// otro tipo (p. ej. HTML) a partir del contenido.
export function storageFileHeaders(contentType: string | undefined, cacheControl: string): Record<string, string> {
  const type = contentType || 'application/octet-stream'
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  }
  if (!IMAGE_TYPES.has(type.split(';')[0].trim().toLowerCase())) {
    headers['Content-Disposition'] = 'attachment'
  }
  return headers
}
