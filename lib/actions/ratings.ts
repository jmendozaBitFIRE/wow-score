'use server'

import { createClient } from '@/lib/supabase/server'

export type RateResult = { ok: true } | { error: string }

export async function rateEvaluationAction(evaluationId: string, rating: number): Promise<RateResult> {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: 'El rating debe ser un entero entre 1 y 5.' }
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'No autorizado' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('company_id')
    .eq('id', user.id)
    .single()

  if (!profile) return { error: 'Perfil no encontrado' }

  // Solo se califica lo que este usuario puede ver. La consulta va con su
  // sesión, así que RLS decide (propias, de su empresa o de su equipo).
  const { data: evaluation } = await supabase
    .from('evaluations')
    .select('id, company_id')
    .eq('id', evaluationId)
    .maybeSingle()

  if (!evaluation || evaluation.company_id !== profile.company_id) {
    return { error: 'Análisis no encontrado.' }
  }

  const { error } = await supabase.from('evaluation_ratings').insert({
    evaluation_id: evaluationId,
    company_id: profile.company_id,
    user_id: user.id,
    rating,
  })

  if (error) {
    // 23505: ya existe una calificación de este usuario para este análisis.
    if (error.code === '23505') return { error: 'Ya calificaste este análisis.' }
    console.error('[ratings] insert error:', error.message)
    return { error: 'No se pudo guardar la calificación.' }
  }

  return { ok: true }
}
