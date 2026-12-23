import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { claimConversions } from '@/lib/conversions'

// Pruebas iniciadas y cobros confirmados por Stripe que el navegador todavía no
// ha mandado a Analytics. Es POST porque al leerlos quedan marcados como
// enviados. Solo el propietario: él es quien paga.
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles')
    .select('company_id, role')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'owner') return NextResponse.json({ conversions: [] })

  return NextResponse.json({ conversions: await claimConversions(admin, profile.company_id) })
}
