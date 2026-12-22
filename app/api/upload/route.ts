import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { matchesFileSignature } from '@/lib/file-signature'
import { checkRateLimit } from '@/lib/rate-limit'

// Tipo permitido → extensiones válidas. La extensión decide después en
// /api/analyze si el archivo se trata como imagen o como guion, así que
// tiene que coincidir con el tipo y con el contenido real.
const ALLOWED_TYPES: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'text/plain': ['txt'],
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
}
const UPLOAD_LIMIT = { max: 20, windowSeconds: 60 }
const MAX_BYTES = 5 * 1024 * 1024 // 5 MB
const BUCKET = 'ad-images'

export async function POST(request: Request) {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Obtener profile y company
  const { data: profile, error: profileError } = await createAdminClient()
    .from('profiles')
    .select('company_id')
    .eq('id', user.id)
    .single()

  if (profileError || !profile) {
    return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
  }

  const { data: company, error: companyError } = await createAdminClient()
    .from('companies')
    .select('id, subscription_status')
    .eq('id', profile.company_id)
    .single()

  if (companyError || !company) {
    return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  }

  if (company.subscription_status !== 'active' && company.subscription_status !== 'trialing') {
    return NextResponse.json(
      { error: 'Se requiere una suscripción activa o un periodo de prueba para subir imágenes.' },
      { status: 403 }
    )
  }

  const allowed = await checkRateLimit(`upload:${user.id}`, UPLOAD_LIMIT.max, UPLOAD_LIMIT.windowSeconds)
  if (!allowed) {
    return NextResponse.json(
      { error: 'Demasiadas subidas seguidas. Espera un minuto y vuelve a intentarlo.' },
      { status: 429 }
    )
  }

  // Leer el archivo del FormData
  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ error: 'No se recibió ningún archivo.' }, { status: 400 })
  }
  const file = formData.get('file')

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'No se recibió ningún archivo.' }, { status: 400 })
  }

  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const allowedExtensions = ALLOWED_TYPES[file.type]
  if (!allowedExtensions || !allowedExtensions.includes(extension)) {
    return NextResponse.json(
      { error: 'Formato no permitido. Usa JPG, PNG, WebP, o PDF/DOC/DOCX/TXT (guion).' },
      { status: 400 }
    )
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: 'El archivo supera el límite de 5 MB.' },
      { status: 400 }
    )
  }

  const arrayBuffer = await file.arrayBuffer()

  // El tipo lo manda el navegador y se puede falsificar: se valida el contenido.
  if (!matchesFileSignature(new Uint8Array(arrayBuffer), file.type)) {
    return NextResponse.json(
      { error: 'El contenido del archivo no coincide con su formato. Verifica que no esté dañado.' },
      { status: 400 }
    )
  }

  const timestamp = Date.now()
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.')
  const storagePath = `${company.id}/${user.id}/${timestamp}-${safeName}`

  const { error: uploadError } = await createAdminClient().storage
    .from(BUCKET)
    .upload(storagePath, arrayBuffer, {
      contentType: file.type,
      upsert: false,
    })

  if (uploadError) {
    console.error('[upload] storage error:', uploadError.message)
    return NextResponse.json({ error: 'No se pudo subir el archivo. Intenta de nuevo.' }, { status: 500 })
  }

  const {
    data: { publicUrl },
  } = createAdminClient().storage.from(BUCKET).getPublicUrl(storagePath)

  return NextResponse.json({ image_url: publicUrl })
}
