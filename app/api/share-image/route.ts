import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { extractAdImagePath, isPathInFolder } from '@/lib/storage-path'
import { storageFileHeaders } from '@/lib/file-signature'

// Sirve el archivo de una evaluación SIN sesión, para /share/[id] — el bucket
// `ad-images` es privado, así que /api/image (que exige auth) no sirve aquí.
// Cada request revalida visibility='public' por su cuenta, sin confiar en
// que quien llama ya lo haya comprobado en la página.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const evaluationId = searchParams.get('evaluationId')

  if (!evaluationId) {
    return new NextResponse('evaluationId is required', { status: 400 })
  }

  const admin = createAdminClient()
  const { data: evaluation } = await admin
    .from('evaluations')
    .select('image_url, visibility, company_id')
    .eq('id', evaluationId)
    .single()

  if (!evaluation || evaluation.visibility !== 'public') {
    return new NextResponse('Not Found', { status: 404 })
  }

  // La ruta tiene que estar dentro de la carpeta de la empresa dueña de la
  // evaluación: así una evaluación no puede apuntar a archivos de otra empresa.
  const path = extractAdImagePath(evaluation.image_url)
  if (!path || !isPathInFolder(path, evaluation.company_id)) {
    return new NextResponse('Not Found', { status: 404 })
  }

  const { data, error } = await admin.storage.from('ad-images').download(path)
  if (error || !data) return new NextResponse('Not Found', { status: 404 })

  return new NextResponse(await data.arrayBuffer(), {
    headers: storageFileHeaders(data.type, 'public, max-age=3600'),
  })
}
