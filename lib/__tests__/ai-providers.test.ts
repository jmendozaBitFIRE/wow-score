import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

process.env.OPENAI_API_KEY ||= 'sk-test'
process.env.ANTHROPIC_API_KEY ||= 'sk-ant-test'

// The OpenAI/Anthropic SDKs capture `fetch` once at client-construction time
// (module load), so the mock must exist on `globalThis` *before* importing
// lib/ai-providers — reassigning global.fetch afterwards would not be seen.
const fetchMock = vi.fn()
global.fetch = fetchMock as unknown as typeof fetch

const {
  callOpenAI, callClaude, generateAlternativeImage, estimateImageCostUsd, parseModelJSON,
  InvalidModelResponseError, ModelRefusalError,
  OPENAI_ANALYSIS_MODEL, CLAUDE_ANALYSIS_MODEL, OPENAI_IMAGE_MODEL,
} = await import('@/lib/ai-providers')

const ANALYSIS_JSON = {
  wow_score: 82,
  dimensiones: {
    insight: 8, claridad: 8, stopping: 8, simplicidad: 8, pert: 8,
    adapt: 8, emocion: 8, recordacion: 8, estetica: 8, relevancia: 8,
  },
  target_fit: {
    tono: 8, codigo_visual: 8, legibilidad: 8, motivador_psicologico: 8, relevancia_cultural: 8,
  },
  fortalezas: ['a', 'b', 'c'],
  oportunidades: ['x', 'y', 'z'],
  veredicto: 'Buen anuncio.',
  sugerencia_alternativa: 'Prueba con un tono más directo.',
}

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function openAIResponse(
  content: string | null,
  usage?: { prompt_tokens: number; completion_tokens: number },
  refusal: string | null = null
) {
  return jsonResponse({
    id: 'chatcmpl-1',
    object: 'chat.completion',
    created: 0,
    model: 'gpt-6.2-sol',
    choices: [{ index: 0, message: { role: 'assistant', content, refusal }, finish_reason: 'stop' }],
    ...(usage ? { usage } : {}),
  })
}

function claudeResponse(
  text: string,
  opts: { stopReason?: string; withThinking?: boolean; usage?: { input_tokens: number; output_tokens: number } } = {}
) {
  return jsonResponse({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-6',
    content: [
      ...(opts.withThinking ? [{ type: 'thinking', thinking: 'pensando...', signature: 'sig' }] : []),
      { type: 'text', text },
    ],
    stop_reason: opts.stopReason ?? 'end_turn',
    stop_sequence: null,
    usage: opts.usage ?? { input_tokens: 1, output_tokens: 1 },
  })
}

function requestBody(callIndex = 0) {
  return JSON.parse((fetchMock.mock.calls[callIndex][1] as RequestInit).body as string)
}

beforeEach(() => {
  fetchMock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('parseModelJSON', () => {
  it('parsea JSON limpio', () => {
    const result = parseModelJSON(JSON.stringify(ANALYSIS_JSON))
    expect(result).toEqual(ANALYSIS_JSON)
  })

  it('parsea JSON envuelto en fences de markdown (```json ... ```)', () => {
    const raw = '```json\n' + JSON.stringify(ANALYSIS_JSON) + '\n```'
    const result = parseModelJSON(raw)
    expect(result).toEqual(ANALYSIS_JSON)
  })

  it('parsea JSON envuelto en fences genéricos (``` ... ```)', () => {
    const raw = '```\n' + JSON.stringify(ANALYSIS_JSON) + '\n```'
    const result = parseModelJSON(raw)
    expect(result).toEqual(ANALYSIS_JSON)
  })

  it('extrae el JSON cuando hay texto antes y después', () => {
    const raw = `Aquí está tu análisis:\n${JSON.stringify(ANALYSIS_JSON)}\nEspero que te sea útil.`
    const result = parseModelJSON(raw)
    expect(result).toEqual(ANALYSIS_JSON)
  })

  it('lanza InvalidModelResponseError con el rawText si el JSON está roto', () => {
    const raw = 'Lo siento, no puedo generar ese análisis en este momento.'
    expect(() => parseModelJSON(raw)).toThrow(InvalidModelResponseError)
    try {
      parseModelJSON(raw)
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidModelResponseError)
      expect((err as InstanceType<typeof InvalidModelResponseError>).rawText).toBe(raw)
    }
  })

  it('lanza InvalidModelResponseError si el JSON está truncado (sin cierre)', () => {
    const raw = '{"wow_score": 82, "dimensiones": {"insight": 8'
    expect(() => parseModelJSON(raw)).toThrow(InvalidModelResponseError)
  })
})

describe('callOpenAI', () => {
  it('retorna { score, breakdown, raw } parseando la respuesta de OpenAI', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    const result = await callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    expect(result.score).toBe(82)
    expect(result.breakdown).toEqual(ANALYSIS_JSON.dimensiones)
    expect(result.raw).toEqual(ANALYSIS_JSON)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.openai.com')
  })

  it('manda el guion como texto (sin image_url) cuando el input es kind:"text"', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    await callOpenAI('system prompt', { kind: 'text', content: 'GUION: hola mundo' })

    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)
    const userContent = body.messages[1].content
    expect(userContent).toHaveLength(1)
    expect(userContent[0].type).toBe('text')
    expect(userContent[0].text).toContain('GUION: hola mundo')
    expect(JSON.stringify(userContent)).not.toContain('image_url')
  })

  it('activa response_format json_object en la petición', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    await callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    const body = JSON.parse(init.body as string)
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('usa el modelo vigente con parámetros de modelo de razonamiento', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    const result = await callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    const body = requestBody()
    expect(body.model).toBe(OPENAI_ANALYSIS_MODEL)
    expect(body.model).not.toBe('gpt-4o')
    expect(result.model).toBe(OPENAI_ANALYSIS_MODEL)
    // max_tokens está deprecado y los modelos de razonamiento no lo aceptan
    expect(body.max_tokens).toBeUndefined()
    // espacio para el razonamiento + 5 fortalezas + 5 oportunidades + veredicto largo
    expect(body.max_completion_tokens).toBeGreaterThanOrEqual(6000)
    expect(body.reasoning_effort).toBe('low')
    expect(body.temperature).toBeUndefined()
  })

  it('un rechazo del modelo no se reintenta: lanza ModelRefusalError de inmediato', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(null, undefined, 'No puedo ayudar con eso.'))

    await expect(
      callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    ).rejects.toThrow(ModelRefusalError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reintenta tras un primer intento con JSON inválido y devuelve bien en el segundo', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(openAIResponse('No puedo procesar esta imagen.'))
      .mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    const promise = callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result.score).toBe(82)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('propaga InvalidModelResponseError tras 3 intentos fallidos', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(openAIResponse('texto no json'))
      .mockResolvedValueOnce(openAIResponse('texto no json otra vez'))
      .mockResolvedValueOnce(openAIResponse('sigue sin ser json'))

    const promise = callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    // Adjunta el handler de rechazo antes de avanzar los timers falsos, para
    // que la promesa nunca quede "unhandled" mientras corre el backoff.
    const assertion = expect(promise).rejects.toThrow(InvalidModelResponseError)
    await vi.runAllTimersAsync()
    await assertion

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('el error tras 3 intentos fallidos lleva el costo acumulado de esos intentos', async () => {
    vi.useFakeTimers()
    const usage = { prompt_tokens: 1000, completion_tokens: 100 }
    fetchMock
      .mockResolvedValueOnce(openAIResponse('no json', usage))
      .mockResolvedValueOnce(openAIResponse('no json', usage))
      .mockResolvedValueOnce(openAIResponse('no json', usage))

    const promise = callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    const caught = promise.catch((e: unknown) => e)
    await vi.runAllTimersAsync()
    const err = await caught

    expect(err).toBeInstanceOf(InvalidModelResponseError)
    // 3 × (1000×$2 + 100×$10)/1M
    expect((err as InstanceType<typeof InvalidModelResponseError>).costUsd).toBeCloseTo(3 * 0.003, 6)
  })

  it('calcula costUsd a partir del usage de tokens de la respuesta', async () => {
    fetchMock.mockResolvedValueOnce(
      openAIResponse(JSON.stringify(ANALYSIS_JSON), { prompt_tokens: 1000, completion_tokens: 500 })
    )

    const result = await callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    // gpt-6.2-sol: $2/1M input, $10/1M output -> 1000*2/1e6 + 500*10/1e6
    expect(result.costUsd).toBeCloseTo(0.002 + 0.005, 6)
  })

  it('sin usage en la respuesta, costUsd es 0 en vez de NaN/undefined', async () => {
    fetchMock.mockResolvedValueOnce(openAIResponse(JSON.stringify(ANALYSIS_JSON)))

    const result = await callOpenAI('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    expect(result.costUsd).toBe(0)
  })
})

describe('callClaude', () => {
  it('retorna { score, breakdown, raw } parseando la respuesta de Claude', async () => {
    fetchMock.mockResolvedValueOnce(claudeResponse(JSON.stringify(ANALYSIS_JSON)))

    const result = await callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    expect(result.score).toBe(82)
    expect(result.breakdown).toEqual(ANALYSIS_JSON.dimensiones)
    expect(result.raw).toEqual(ANALYSIS_JSON)
    expect(result.model).toBe(CLAUDE_ANALYSIS_MODEL)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.anthropic.com')
  })

  it('usa claude-sonnet-5-6 con esfuerzo bajo, margen para thinking y sin parámetros de muestreo', async () => {
    fetchMock.mockResolvedValueOnce(claudeResponse(JSON.stringify(ANALYSIS_JSON)))

    await callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    const body = requestBody()
    expect(body.model).toBe('claude-sonnet-5-6')
    expect(body.output_config).toEqual({ effort: 'low' })
    expect(body.max_tokens).toBeGreaterThanOrEqual(6000)
    // Sonnet 5.6 rechaza con 400: thinking desactivado o con presupuesto, y temperature/top_p/top_k
    expect(body.thinking).toBeUndefined()
    expect(body.temperature).toBeUndefined()
    expect(body.top_p).toBeUndefined()
    expect(body.top_k).toBeUndefined()
  })

  it('lee el JSON aunque la respuesta empiece con un bloque de thinking', async () => {
    fetchMock.mockResolvedValueOnce(claudeResponse(JSON.stringify(ANALYSIS_JSON), { withThinking: true }))

    const result = await callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    expect(result.score).toBe(82)
  })

  it('stop_reason "refusal" lanza ModelRefusalError sin reintentar', async () => {
    fetchMock.mockResolvedValueOnce(claudeResponse('', { stopReason: 'refusal' }))

    await expect(
      callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    ).rejects.toThrow(ModelRefusalError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reintenta tras un primer intento con JSON inválido y devuelve bien en el segundo', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(claudeResponse('No puedo procesar esta imagen.'))
      .mockResolvedValueOnce(claudeResponse(JSON.stringify(ANALYSIS_JSON)))

    const promise = callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    await vi.runAllTimersAsync()
    const result = await promise

    expect(result.score).toBe(82)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('propaga InvalidModelResponseError tras 3 intentos fallidos, reforzando el prompt en cada reintento', async () => {
    vi.useFakeTimers()
    fetchMock
      .mockResolvedValueOnce(claudeResponse('texto no json'))
      .mockResolvedValueOnce(claudeResponse('texto no json otra vez'))
      .mockResolvedValueOnce(claudeResponse('sigue sin ser json'))

    const promise = callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })
    const assertion = expect(promise).rejects.toThrow(InvalidModelResponseError)
    await vi.runAllTimersAsync()
    await assertion

    expect(fetchMock).toHaveBeenCalledTimes(3)

    // El 2do y 3er intento deben llevar el system prompt reforzado, una sola vez.
    const secondBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string)
    const thirdBody = JSON.parse((fetchMock.mock.calls[2][1] as RequestInit).body as string)
    const reinforcementCount = (text: string) =>
      (text.match(/Responde ÚNICAMENTE con JSON válido/g) ?? []).length
    expect(reinforcementCount(secondBody.system)).toBe(1)
    expect(reinforcementCount(thirdBody.system)).toBe(1)
  })

  it('calcula costUsd a partir del usage de Claude (input_tokens/output_tokens)', async () => {
    fetchMock.mockResolvedValueOnce(claudeResponse(JSON.stringify(ANALYSIS_JSON)))

    const result = await callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(
      claudeResponse(JSON.stringify(ANALYSIS_JSON), { usage: { input_tokens: 3000, output_tokens: 2000 } })
    )
    const big = await callClaude('system prompt', { kind: 'image', url: 'https://example.com/image.png' })

    // claudeResponse() usa { input_tokens: 1, output_tokens: 1 }; sonnet 5.6: $2/$10 por 1M
    expect(result.costUsd).toBeCloseTo((1 * 2 + 1 * 10) / 1_000_000, 10)
    // 3000×$2/1M + 2000×$10/1M = 0.006 + 0.02
    expect(big.costUsd).toBeCloseTo(0.026, 6)
  })
})

describe('generateAlternativeImage', () => {
  function imageResponse(usage?: Record<string, unknown>) {
    return jsonResponse({
      created: 0,
      data: [{ b64_json: Buffer.from('fake-png').toString('base64') }],
      ...(usage ? { usage } : {}),
    })
  }

  it('usa el modelo GPT Image vigente sin parámetros exclusivos de DALL·E', async () => {
    fetchMock.mockResolvedValueOnce(imageResponse())

    const result = await generateAlternativeImage('Un anuncio con fondo naranja')

    const body = requestBody()
    expect(body.model).toBe(OPENAI_IMAGE_MODEL)
    expect(body.model).not.toBe('dall-e-3')
    expect(body.size).toBe('1024x1024')
    expect(body.quality).toBe('medium')
    expect(body.output_format).toBe('png')
    // GPT Image siempre devuelve base64 y rechaza response_format/style
    expect(body.response_format).toBeUndefined()
    expect(body.style).toBeUndefined()
    expect(Buffer.from(result.base64, 'base64').toString()).toBe('fake-png')
  })

  it('calcula el costo con el usage de tokens de la respuesta', async () => {
    fetchMock.mockResolvedValueOnce(imageResponse({
      input_tokens: 200,
      input_tokens_details: { text_tokens: 200, image_tokens: 0 },
      output_tokens: 1449,
      total_tokens: 1649,
    }))

    const result = await generateAlternativeImage('prompt')

    // 200×$5/1M + 1449×$30/1M
    expect(result.costUsd).toBeCloseTo(0.001 + 0.04347, 6)
  })

  it('sin usage, usa el costo típico de una imagen 1024×1024 medium', () => {
    expect(estimateImageCostUsd(undefined)).toBeCloseTo(0.0435, 6)
  })

  it('lanza error si OpenAI no devuelve imagen', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ created: 0, data: [] }))

    await expect(generateAlternativeImage('prompt')).rejects.toThrow('OpenAI no devolvió una imagen.')
  })
})
