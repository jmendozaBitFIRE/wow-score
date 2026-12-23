import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { POST } from '../route'

// ─────────────────────────────────────────────────────────────
// Mutable state — hoisted so it's available inside vi.mock()
// factories before any imports are resolved.
// ─────────────────────────────────────────────────────────────
const state = vi.hoisted(() => ({
  sessionUser: { id: 'user-1' } as { id: string } | null,
  profile: { company_id: 'company-1' } as { company_id: string; is_admin?: boolean } | null,
  company: {
    id: 'company-1',
    subscription_status: 'active',
    subscription_plan: 'solo_monthly',
    trial_credits: 0,
    monthly_credits: 5,
    credits_reset_at: null,
  } as Record<string, unknown> | null,
  insertedEvaluation: null as Record<string, unknown> | null,
  evaluationCount: 1 as number | null,
  openaiResult: {
    model: 'gpt-6.2-sol',
    score: 80,
    breakdown: { insight: 8, claridad: 8, stopping: 8, simplicidad: 8, pert: 8, adapt: 8, emocion: 8, recordacion: 8, estetica: 8, relevancia: 8 },
    targetFit: { tono: 10, codigo_visual: 10, legibilidad: 10, motivador_psicologico: 10, relevancia_cultural: 10 },
    raw: { wow_score: 80, dimensiones: {}, target_fit: {}, fortalezas: ['a', 'b', 'c'], oportunidades: ['x', 'y', 'z'], veredicto: 'ok openai', sugerencia_alternativa: 'prueba openai' },
    costUsd: 0.01,
    inputTokens: 100,
    outputTokens: 50,
  },
  claudeResult: {
    model: 'claude-sonnet-5-6',
    score: 90,
    breakdown: { insight: 9, claridad: 9, stopping: 9, simplicidad: 9, pert: 9, adapt: 9, emocion: 9, recordacion: 9, estetica: 9, relevancia: 9 },
    targetFit: { tono: 10, codigo_visual: 10, legibilidad: 10, motivador_psicologico: 10, relevancia_cultural: 10 },
    raw: { wow_score: 90, dimensiones: {}, target_fit: {}, fortalezas: ['a', 'b', 'c'], oportunidades: ['x', 'y', 'z'], veredicto: 'ok claude' },
  },
  callOpenAICalls: 0,
  callClaudeCalls: 0,
  openaiThrowsInvalidResponse: false,
  claudeThrowsInvalidResponse: false,
  openaiThrowsError: false,
  claudeThrowsError: false,
  generateAlternativeImageCalls: 0,
  altImageThrows: false,
  altUploadError: null as string | null,
  rateLimitAllowed: true,
  consumeResult: 'monthly' as string | null,
  consumeError: null as string | null,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  signedPaths: [] as string[],
}))

// ─────────────────────────────────────────────────────────────
// Module mocks
// ─────────────────────────────────────────────────────────────
vi.mock('@/lib/supabase/server', () => ({
  createClient: () =>
    Promise.resolve({
      auth: {
        getUser: () => Promise.resolve({ data: { user: state.sessionUser }, error: null }),
      },
    }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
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
      if (table === 'companies') {
        return {
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: state.company, error: null }),
            }),
          }),
          update: () => ({
            eq: () => Promise.resolve({ data: null, error: null }),
          }),
        }
      }
      if (table === 'evaluations') {
        return {
          select: () => ({ eq: () => Promise.resolve({ count: state.evaluationCount, error: null }) }),
          insert: (data: Record<string, unknown>) => {
            state.insertedEvaluation = data
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: { id: 'eval-1', created_at: '2026-01-01T00:00:00Z' },
                    error: null,
                  }),
              }),
            }
          },
        }
      }
      return {}
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args })
      if (name === 'check_rate_limit') return Promise.resolve({ data: state.rateLimitAllowed, error: null })
      if (name === 'consume_credit') {
        return Promise.resolve(
          state.consumeError
            ? { data: null, error: { message: state.consumeError } }
            : { data: state.consumeResult, error: null }
        )
      }
      return Promise.resolve({ data: null, error: null })
    },
    storage: {
      from: () => ({
        createSignedUrl: (path: string) => {
          state.signedPaths.push(path)
          return Promise.resolve({ data: { signedUrl: 'https://signed.example/img.png' }, error: null })
        },
        upload: () =>
          Promise.resolve({ data: null, error: state.altUploadError ? { message: state.altUploadError } : null }),
      }),
    },
  }),
}))

// No se usa importOriginal: el módulo real construye clientes OpenAI/Anthropic
// al importarse (requiere credenciales). Se redefine InvalidModelResponseError
// con la misma forma — route.ts importa la clase de este mismo mock, así que
// el `instanceof` sigue siendo válido dentro de su propio grafo de módulos.
vi.mock('@/lib/ai-providers', () => {
  class InvalidModelResponseError extends Error {
    readonly rawText: string
    costUsd: number | null = 0.002
    constructor(rawText: string) {
      super('El modelo no devolvió un JSON válido.')
      this.name = 'InvalidModelResponseError'
      this.rawText = rawText
    }
  }
  return {
    InvalidModelResponseError,
    callOpenAI: () => {
      state.callOpenAICalls++
      if (state.openaiThrowsInvalidResponse) {
        return Promise.reject(new InvalidModelResponseError('respuesta no-json de openai'))
      }
      if (state.openaiThrowsError) {
        return Promise.reject(new Error('404 The model `gpt-6.2-sol` does not exist'))
      }
      return Promise.resolve(state.openaiResult)
    },
    callClaude: () => {
      state.callClaudeCalls++
      if (state.claudeThrowsInvalidResponse) {
        return Promise.reject(new InvalidModelResponseError('respuesta no-json de claude'))
      }
      if (state.claudeThrowsError) {
        return Promise.reject(new Error('529 overloaded_error'))
      }
      return Promise.resolve(state.claudeResult)
    },
    generateAlternativeImage: () => {
      state.generateAlternativeImageCalls++
      if (state.altImageThrows) {
        return Promise.reject(new Error('fallo generando imagen'))
      }
      return Promise.resolve({ base64: Buffer.from('fake-png').toString('base64'), costUsd: 0.04 })
    },
  }
})

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────
function makeRequest(body: unknown) {
  return new Request('http://localhost/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const VALID_BODY = {
  image_url: 'https://x.supabase.co/storage/v1/object/sign/ad-images/company-1/user-1/123-test.png?token=abc',
  medio: 'TV',
  objetivo: 'Branding',
  genero: ['Hombres'],
  edad: ['35-44'],
  nse: ['ABC+'],
}

beforeEach(() => {
  state.sessionUser = { id: 'user-1' }
  state.profile = { company_id: 'company-1' }
  state.company = {
    id: 'company-1',
    subscription_status: 'active',
    subscription_plan: 'solo_monthly',
    trial_credits: 0,
    monthly_credits: 5,
    credits_reset_at: null,
  }
  state.insertedEvaluation = null
  state.callOpenAICalls = 0
  state.callClaudeCalls = 0
  state.openaiThrowsError = false
  state.claudeThrowsError = false
  state.openaiThrowsInvalidResponse = false
  state.claudeThrowsInvalidResponse = false
  state.generateAlternativeImageCalls = 0
  state.altImageThrows = false
  state.altUploadError = null
  state.rateLimitAllowed = true
  state.consumeResult = 'monthly'
  state.consumeError = null
  state.rpcCalls = []
  state.signedPaths = []
})

const rpcNames = () => state.rpcCalls.map((c) => c.name)

afterEach(() => {
  vi.restoreAllMocks()
})

// ─────────────────────────────────────────────────────────────
// POST /api/analyze — selección de proveedor A/B
// ─────────────────────────────────────────────────────────────
describe('POST /api/analyze — selección de proveedor A/B', () => {
  it('usa OpenAI y persiste provider="openai" cuando Math.random() < 0.5', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.provider).toBe('openai')
    expect(body.wow_base_score).toBe(80)
    expect(body.wow_score).toBe(84)
    expect(body.target_fit.wtm).toBe(1.05)
    expect(state.insertedEvaluation?.provider).toBe('openai')
    expect(state.callOpenAICalls).toBe(1)
    expect(state.callClaudeCalls).toBe(0)
  })

  it('usa Claude y persiste provider="claude" cuando Math.random() >= 0.5', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9)

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.provider).toBe('claude')
    expect(body.wow_base_score).toBe(90)
    expect(body.wow_score).toBe(94.5)
    expect(state.insertedEvaluation?.provider).toBe('claude')
    expect(state.callClaudeCalls).toBe(1)
    expect(state.callOpenAICalls).toBe(0)
  })
})

describe('POST /api/analyze — primera evaluación', () => {
  it.each([[1, true], [2, false], [null, false]])('con %s evaluaciones guardadas → %s', async (count, expected) => {
    state.evaluationCount = count
    const body = await (await POST(makeRequest(VALID_BODY))).json()
    expect(body.first_evaluation).toBe(expected)
  })
})

// ─────────────────────────────────────────────────────────────
// POST /api/analyze — respaldo entre proveedores
// ─────────────────────────────────────────────────────────────
describe('POST /api/analyze — respaldo entre proveedores', () => {
  it('si OpenAI devuelve JSON inválido, reintenta con Claude y guarda provider="claude"', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1) // primario = openai
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.openaiThrowsInvalidResponse = true
    state.profile = { company_id: 'company-1', is_admin: true }

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.provider).toBe('claude')
    expect(body.wow_base_score).toBe(90)
    expect(state.callOpenAICalls).toBe(1)
    expect(state.callClaudeCalls).toBe(1)
    expect(state.insertedEvaluation?.provider).toBe('claude')
    expect(state.insertedEvaluation?.feedback_json).toMatchObject({
      model: 'claude-sonnet-5-6',
      fallback_from: 'openai',
    })
    // se registra el fallo con el rawText, sin exponerlo al cliente
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('[analyze]'),
      expect.objectContaining({ provider: 'openai', rawText: 'respuesta no-json de openai' })
    )
    expect(JSON.stringify(body)).not.toContain('respuesta no-json de openai')
    // costo: intento fallido (0.002) + claude (sin costUsd en el mock → null)
    expect(body.cost_usd).toBeNull()
  })

  it('si Claude falla por un error del API, reintenta con OpenAI y suma el costo del intento fallido', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9) // primario = claude
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.claudeThrowsError = true
    state.profile = { company_id: 'company-1', is_admin: true }

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.provider).toBe('openai')
    expect(state.callClaudeCalls).toBe(1)
    expect(state.callOpenAICalls).toBe(1)
    expect(state.insertedEvaluation?.feedback_json).toMatchObject({
      model: 'gpt-6.2-sol',
      fallback_from: 'claude',
    })
    // un error del API no trae costo: texto openai (0.01) + imagen (0.04)
    expect(body.cost_usd).toBeCloseTo(0.05)
  })

  it('suma el costo del intento fallido con JSON inválido al total', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9) // primario = claude
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.claudeThrowsInvalidResponse = true
    state.profile = { company_id: 'company-1', is_admin: true }

    const res = await POST(makeRequest(VALID_BODY))
    const body = await res.json()

    // claude fallido (0.002) + openai (0.01) + imagen (0.04)
    expect(body.cost_usd).toBeCloseTo(0.052)
  })

  it('sin fallo no hay respaldo: fallback_from queda en null', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)

    await POST(makeRequest(VALID_BODY))

    expect(state.callClaudeCalls).toBe(0)
    expect(state.insertedEvaluation?.feedback_json).toMatchObject({ model: 'gpt-6.2-sol', fallback_from: null })
  })

  it('si fallan ambos proveedores, responde 502 con mensaje genérico y no guarda la evaluación', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.openaiThrowsInvalidResponse = true
    state.claudeThrowsError = true

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(502)

    const body = await res.json()
    expect(body.error).toBe('El análisis falló, intenta de nuevo.')
    expect(JSON.stringify(body)).not.toContain('529')
    expect(state.callOpenAICalls).toBe(1)
    expect(state.callClaudeCalls).toBe(1)
    expect(state.insertedEvaluation).toBeNull()
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('[analyze]'),
      expect.objectContaining({ provider: 'claude', message: '529 overloaded_error' })
    )
  })
})

// ─────────────────────────────────────────────────────────────
// POST /api/analyze — imagen de la sugerencia alternativa
// ─────────────────────────────────────────────────────────────
describe('POST /api/analyze — imagen de sugerencia alternativa', () => {
  it('genera y sube la imagen para una pieza visual, y suma su costo al total (admin)', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1) // openai
    state.profile = { company_id: 'company-1', is_admin: true }

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(state.generateAlternativeImageCalls).toBe(1)
    expect(body.sugerencia_alternativa_imagen_path).toMatch(/^company-1\/user-1\/alt-\d+\.png$/)
    expect(state.insertedEvaluation?.feedback_json).toMatchObject({
      sugerencia_alternativa_imagen_path: body.sugerencia_alternativa_imagen_path,
    })
    // costo texto (0.01) + costo imagen (0.04)
    expect(body.cost_usd).toBeCloseTo(0.05)
    expect(state.insertedEvaluation?.cost_usd).toBeCloseTo(0.05)
  })

  it('si la generación de la imagen falla, el análisis sigue adelante sin ella', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.altImageThrows = true

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.sugerencia_alternativa_imagen_path).toBeNull()
    expect(state.insertedEvaluation?.feedback_json).toMatchObject({ sugerencia_alternativa_imagen_path: null })
  })

  it('si la subida a storage falla, se guarda sin imagen pero el análisis no se rompe', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.altUploadError = 'bucket error'

    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)

    const body = await res.json()
    expect(body.sugerencia_alternativa_imagen_path).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────
// POST /api/analyze — seguridad (auditoría 2026-12)
// ─────────────────────────────────────────────────────────────
describe('POST /api/analyze — archivos de otra empresa (A2)', () => {
  it.each([
    ['otra empresa', 'https://x.supabase.co/storage/v1/object/public/ad-images/company-2/user-9/1-a.png'],
    ['otro usuario de la misma empresa', 'https://x.supabase.co/storage/v1/object/public/ad-images/company-1/user-2/1-a.png'],
    ['ruta con ..', 'https://x.supabase.co/storage/v1/object/public/ad-images/company-1/user-1/../../company-2/user-9/1-a.png'],
    ['ruta codificada con %2e%2e', 'https://x.supabase.co/storage/v1/object/public/ad-images/company-1/user-1/%2e%2e/%2e%2e/company-2/x.png'],
  ])('rechaza %s con 403 sin firmar la URL ni gastar crédito', async (_label, image_url) => {
    const res = await POST(makeRequest({ ...VALID_BODY, image_url }))
    expect(res.status).toBe(403)
    expect(state.signedPaths).toEqual([])
    expect(rpcNames()).not.toContain('consume_credit')
    expect(state.callOpenAICalls + state.callClaudeCalls).toBe(0)
  })

  it('acepta su propio archivo', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(200)
    expect(state.signedPaths).toEqual(['company-1/user-1/123-test.png'])
  })
})

describe('POST /api/analyze — créditos y límite de peticiones (A3)', () => {
  it('descuenta el crédito de forma atómica antes de llamar a la IA', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    await POST(makeRequest(VALID_BODY))
    expect(rpcNames()).toEqual(['check_rate_limit', 'consume_credit'])
    expect(state.rpcCalls[1].args).toEqual({ p_company: 'company-1' })
  })

  it('si el descuento atómico no encuentra créditos (carrera), responde 403 sin llamar a la IA', async () => {
    state.consumeResult = null
    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(403)
    expect(state.callOpenAICalls + state.callClaudeCalls).toBe(0)
    expect(state.insertedEvaluation).toBeNull()
  })

  it('si la base falla al descontar, no llama a la IA', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.consumeError = 'function consume_credit does not exist'
    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('consume_credit')
    expect(state.callOpenAICalls + state.callClaudeCalls).toBe(0)
  })

  it('si fallan ambos proveedores, devuelve el crédito', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.consumeResult = 'trial'
    state.openaiThrowsError = true
    state.claudeThrowsError = true
    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(502)
    expect(state.rpcCalls.at(-1)).toEqual({ name: 'refund_credit', args: { p_company: 'company-1', p_kind: 'trial' } })
  })

  it('con éxito no devuelve el crédito', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1)
    await POST(makeRequest(VALID_BODY))
    expect(rpcNames()).not.toContain('refund_credit')
  })

  it('responde 429 cuando se pasa del límite de peticiones', async () => {
    state.rateLimitAllowed = false
    const res = await POST(makeRequest(VALID_BODY))
    expect(res.status).toBe(429)
    expect(state.rpcCalls[0]).toEqual({
      name: 'check_rate_limit',
      args: { p_key: 'analyze:user-1', p_max: 6, p_window_seconds: 60 },
    })
    expect(rpcNames()).not.toContain('consume_credit')
    expect(state.callOpenAICalls + state.callClaudeCalls).toBe(0)
  })
})
