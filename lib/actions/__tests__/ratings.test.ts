import { describe, it, expect, beforeEach, vi } from 'vitest'
import { rateEvaluationAction } from '../ratings'

// ─────────────────────────────────────────────────────────────
// Mutable state — hoisted so it's available inside vi.mock()
// factories before any imports are resolved.
// ─────────────────────────────────────────────────────────────
const state = vi.hoisted(() => ({
  sessionUser: { id: 'user-1' } as { id: string } | null,
  profile: { company_id: 'company-1' } as { company_id: string } | null,
  // Lo que RLS deja ver al usuario (null = no la ve)
  evaluation: { id: 'eval-1', company_id: 'company-1' } as { id: string; company_id: string } | null,
  insertedRow: null as Record<string, unknown> | null,
  insertError: null as { message: string; code?: string } | null,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () =>
    Promise.resolve({
      auth: {
        getUser: () => Promise.resolve({ data: { user: state.sessionUser }, error: null }),
      },
      from: (table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: state.profile, error: null }),
              }),
            }),
          }
        }
        if (table === 'evaluations') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve({ data: state.evaluation, error: null }),
              }),
            }),
          }
        }
        if (table === 'evaluation_ratings') {
          return {
            insert: (data: Record<string, unknown>) => {
              state.insertedRow = data
              return Promise.resolve({ data: null, error: state.insertError })
            },
          }
        }
        return {}
      },
    }),
}))

beforeEach(() => {
  state.sessionUser = { id: 'user-1' }
  state.profile = { company_id: 'company-1' }
  state.evaluation = { id: 'eval-1', company_id: 'company-1' }
  state.insertedRow = null
  state.insertError = null
})

describe('rateEvaluationAction', () => {
  it('rechaza sin sesión', async () => {
    state.sessionUser = null
    expect(await rateEvaluationAction('eval-1', 5)).toEqual({ error: expect.stringMatching(/no autorizado/i) })
    expect(state.insertedRow).toBeNull()
  })

  it.each([0, 6, -1, 3.5])('rechaza rating fuera de 1-5 (%s)', async (rating) => {
    expect(await rateEvaluationAction('eval-1', rating)).toEqual({ error: expect.stringMatching(/1 y 5/) })
    expect(state.insertedRow).toBeNull()
  })

  it('inserta la calificación con datos válidos y respeta RLS (createClient, no admin)', async () => {
    expect(await rateEvaluationAction('eval-1', 4)).toEqual({ ok: true })
    expect(state.insertedRow).toEqual({
      evaluation_id: 'eval-1',
      company_id: 'company-1',
      user_id: 'user-1',
      rating: 4,
    })
  })

  it('no permite calificar un análisis que el usuario no puede ver', async () => {
    state.evaluation = null
    expect(await rateEvaluationAction('eval-ajena', 4)).toEqual({ error: 'Análisis no encontrado.' })
    expect(state.insertedRow).toBeNull()
  })

  it('no permite calificar un análisis de otra empresa', async () => {
    state.evaluation = { id: 'eval-1', company_id: 'company-2' }
    expect(await rateEvaluationAction('eval-1', 4)).toEqual({ error: 'Análisis no encontrado.' })
    expect(state.insertedRow).toBeNull()
  })

  it('si ya calificó (índice único), avisa sin exponer el error de la base', async () => {
    state.insertError = { message: 'duplicate key value violates unique constraint', code: '23505' }
    expect(await rateEvaluationAction('eval-1', 3)).toEqual({ error: 'Ya calificaste este análisis.' })
  })

  it('cualquier otro error de la base se muestra genérico', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.insertError = { message: 'new row violates row-level security policy' }
    const result = await rateEvaluationAction('eval-1', 3)
    expect(result).toEqual({ error: 'No se pudo guardar la calificación.' })
  })
})
