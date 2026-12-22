import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAnnualPlan } from '@/lib/plans'
import {
  WOW_FORMULAS, GLOSARIO, calcTargetFitScore, calcWTM, calcWowFinal,
  type Medio, type Objetivo, type Genero, type Edad, type NSE,
} from '@/lib/wow-formulas'
import {
  callOpenAI, callClaude, generateAlternativeImage, InvalidModelResponseError,
  type AIProvider, type AIProviderResult, type CreativeInput,
} from '@/lib/ai-providers'
import { getScriptExtension, extractScriptText } from '@/lib/extract-text'

const MEDIOS: Medio[] = ['TV', 'Radio', 'OOH', 'DOOH', 'Digital', 'Impresos', 'Cine']
const OBJETIVOS: Objetivo[] = ['Branding', 'Ventas', 'Lanzamiento', 'Promocion', 'Informativo', 'BrandLove']
const GENEROS: Genero[] = ['Mujeres', 'Hombres']
const EDADES: Edad[] = ['18-24', '25-34', '35-44', '45-54', '55+']
const NSES: NSE[] = ['ABC+', 'C/C-', 'D+/D', 'E']

interface AnalyzeBody {
  image_url: string
  medio: Medio
  objetivo: Objetivo
  genero: Genero[]
  edad: Edad[]
  nse: NSE[]
}

function buildSystemPrompt(
  medio: Medio, objetivo: Objetivo, formula: typeof WOW_FORMULAS[string],
  genero: Genero[], edad: Edad[], nse: NSE[], isText: boolean
): string {
  const { bondad, pesos } = formula
  const generoLabel = genero.join(' y ')
  const edadLabel = edad.join(' y ')
  const nseLabel = nse.join(' y ')
  return `Eres un evaluador experto en creatividad publicitaria de una consultora internacional de innovación y branding. \
Evalúa el anuncio usando la Fórmula WOW Score para ${medio} × ${objetivo}.
Bondad del medio: ${bondad}.

IDIOMA (obligatorio): responde siempre en español neutro, sin importar el idioma del anuncio, guion o texto que estés evaluando. Nunca respondas en inglés ni en ningún otro idioma, aunque la pieza analizada esté en otro idioma.

Glosario oficial de variables — usa exclusivamente estas definiciones al calificar, ninguna variable puede evaluarse con un criterio distinto:
- Insight: ${GLOSARIO.insight}
- Claridad: ${GLOSARIO.claridad}
- Stopping: ${GLOSARIO.stopping}
- Simplicidad: ${GLOSARIO.simplicidad}
- Pertinencia: ${GLOSARIO.pert}
- Adaptación: ${GLOSARIO.adapt}
- Emoción: ${GLOSARIO.emocion}
- Recordación: ${GLOSARIO.recordacion}
- Estética: ${GLOSARIO.estetica}
- Relevancia: ${GLOSARIO.relevancia}

Evalúa cada dimensión de 0 a 100 con estos pesos exactos:
Insight ${pesos.insight}%, Claridad ${pesos.claridad}%, \
Stopping ${pesos.stopping}%, Simplicidad ${pesos.simplicidad}%,
Pertinencia ${pesos.pert}%, Adaptabilidad ${pesos.adapt}%,
Emoción ${pesos.emocion}%, Recordación ${pesos.recordacion}%,
Estética ${pesos.estetica}%, Relevancia ${pesos.relevancia}%.

El WOW Base Score = suma de (score_dimension × peso/100).

Target Fit (WTM 3.1) — el target de esta evaluación es: género ${generoLabel}, edad ${edadLabel}, NSE ${nseLabel}.
Califica de 1 a 10 qué tan bien conecta la pieza con ESE target en estas 5 variables:
- Tono de Comunicación: ¿le habla en su idioma? ¿usa el tono correcto? ¿se siente aspiracional, cercano o confiable para ese target?
- Código Visual: ¿la imagen representa al target? ¿los colores y la estética generan conexión o se sienten familiares/aspiracionales para él?
- Legibilidad: ¿el tamaño de letra es adecuado? ¿hay demasiada información? ¿el contraste ayuda a leer rápido?
- Motivador Psicológico: ¿el mensaje activa los drivers típicos de ese NSE (ABC+: status/exclusividad/innovación/prestigio; C/C-: valor/familia/practicidad; D+/D: ahorro/necesidad/confianza; E: accesibilidad/seguridad/solución inmediata)?
- Relevancia Cultural: ¿se siente actual? ¿usa referencias culturales correctas para ese target? ¿habla desde su mundo?

Estandarización de resultados ejecutivos (obligatoria — respeta los límites de longitud, ni muy cortos ni muy largos):
- "fortalezas": entre 3 y 5. Cada una es UNA sola oración de máximo 25 palabras, específica y sustentada en los resultados. Nada genérico ni repetido.
- "oportunidades": entre 3 y 5. Cada una es UNA sola oración de máximo 25 palabras: el problema + una recomendación concreta. Nada genérico ni repetido.
- "veredicto": un único párrafo de 80 a 120 palabras (ni menos, ni más) que resuma el potencial de la propuesta, el principal diferenciador, el riesgo principal (si existe) y una recomendación clara. Lenguaje profesional y directo, sin relleno ni repetir lo ya dicho en fortalezas/oportunidades.

Sugerencia alternativa (obligatoria): ${isText
    ? 'reescribe una versión alternativa COMPLETA del guion/spot que corrija las oportunidades detectadas — no una descripción, el guion mismo, listo para usarse.'
    : 'describe en detalle una pieza visual alternativa (composición, mensaje principal, elementos visuales, tono) que resolvería las oportunidades detectadas y elevaría el WOW Score — no generes una imagen, redacta la idea con precisión suficiente para que un diseñador la ejecute.'
  } Entre 60 y 150 palabras, en español.

Recuerda: toda la respuesta (fortalezas, oportunidades, veredicto, sugerencia_alternativa) va en español, sin excepción.

Responde ÚNICAMENTE con un JSON válido, sin texto adicional, sin markdown:
{
  "wow_score": number,
  "dimensiones": {
    "insight": number, "claridad": number, "stopping": number,
    "simplicidad": number, "pert": number, "adapt": number,
    "emocion": number, "recordacion": number, "estetica": number,
    "relevancia": number
  },
  "target_fit": {
    "tono": number, "codigo_visual": number, "legibilidad": number,
    "motivador_psicologico": number, "relevancia_cultural": number
  },
  "fortalezas": string[],
  "oportunidades": string[],
  "veredicto": string,
  "sugerencia_alternativa": string
}`
}

// Registra por qué falló un proveedor sin exponer detalles al cliente.
// evaluationId: aún no existe — el fallo ocurre antes del insert en `evaluations`.
function logProviderFailure(provider: AIProvider, err: unknown) {
  if (err instanceof InvalidModelResponseError) {
    console.error('[analyze] respuesta de IA no parseable como JSON tras reintentos', {
      provider,
      evaluationId: null,
      rawText: err.rawText,
    })
    return
  }
  console.error('[analyze] fallo al llamar al proveedor de IA', {
    provider,
    evaluationId: null,
    message: err instanceof Error ? err.message : String(err),
  })
}

// Un intento que devolvió respuestas inválidas sí se facturó: su costo viaja
// en el error para sumarlo al total de la evaluación.
function failedCostUsd(err: unknown): number {
  return err instanceof InvalidModelResponseError ? err.costUsd ?? 0 : 0
}

export async function POST(request: Request) {
  // ── 1. Autenticación ──────────────────────────────────────
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // ── 2. Verificar subscription activa ─────────────────────
  const { data: profile } = await createAdminClient()
    .from('profiles')
    .select('company_id, is_admin')
    .eq('id', user.id)
    .single()

  if (!profile) {
    return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
  }

  const { data: company } = await createAdminClient()
    .from('companies')
    .select('id, subscription_status, subscription_plan, trial_credits, monthly_credits, credits_reset_at')
    .eq('id', profile.company_id)
    .single()

  if (!company) {
    return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  }

  if (company.subscription_status !== 'active' && company.subscription_status !== 'trialing') {
    return NextResponse.json(
      { error: 'Se requiere una suscripción activa o en periodo de prueba para analizar imágenes.' },
      { status: 403 }
    )
  }

  // Lazy reset de créditos para planes anuales
  let currentMonthlyCredits = company.monthly_credits
  let currentResetAt = company.credits_reset_at

  if (
    company.subscription_status === 'active' &&
    isAnnualPlan(company.subscription_plan) &&
    currentResetAt
  ) {
    const resetDate = new Date(currentResetAt)
    const now = new Date()

    if (now >= resetDate) {
      // Avanzar el mes
      resetDate.setMonth(resetDate.getMonth() + 1)
      currentResetAt = resetDate.toISOString()
      
      let creditsToReset = 10
      if (company.subscription_plan) {
        const { data: planData } = await createAdminClient()
          .from('plan_prices')
          .select('monthly_credits')
          .eq('plan_key', company.subscription_plan)
          .single()
        if (planData) creditsToReset = planData.monthly_credits
      }
      currentMonthlyCredits = creditsToReset

      await createAdminClient()
        .from('companies')
        .update({ monthly_credits: creditsToReset, credits_reset_at: currentResetAt })
        .eq('id', company.id)
    }
  }

  // Verificar si tiene créditos
  let consumeType: 'trial' | 'monthly' | null = null
  if (company.trial_credits > 0) {
    consumeType = 'trial'
  } else if (currentMonthlyCredits > 0) {
    consumeType = 'monthly'
  }

  if (!consumeType) {
    return NextResponse.json(
      { error: 'No tienes créditos disponibles.' },
      { status: 403 }
    )
  }

  // ── 3. Validar body ───────────────────────────────────────
  let body: AnalyzeBody
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 })
  }

  const { image_url, medio, objetivo, genero, edad, nse } = body

  if (!image_url || typeof image_url !== 'string') {
    return NextResponse.json({ error: 'image_url es requerido.' }, { status: 400 })
  }
  if (!MEDIOS.includes(medio)) {
    return NextResponse.json({ error: `Medio no válido. Valores: ${MEDIOS.join(', ')}` }, { status: 400 })
  }
  if (!OBJETIVOS.includes(objetivo)) {
    return NextResponse.json({ error: `Objetivo no válido. Valores: ${OBJETIVOS.join(', ')}` }, { status: 400 })
  }
  if (!Array.isArray(genero) || genero.length === 0 || !genero.every((g) => GENEROS.includes(g))) {
    return NextResponse.json({ error: `Género no válido. Valores: ${GENEROS.join(', ')}` }, { status: 400 })
  }
  if (!Array.isArray(edad) || edad.length === 0 || !edad.every((a) => EDADES.includes(a))) {
    return NextResponse.json({ error: `Edad no válida. Valores: ${EDADES.join(', ')}` }, { status: 400 })
  }
  if (!Array.isArray(nse) || nse.length === 0 || !nse.every((n) => NSES.includes(n))) {
    return NextResponse.json({ error: `NSE no válido. Valores: ${NSES.join(', ')}` }, { status: 400 })
  }

  // ── 4. Seleccionar fórmula ────────────────────────────────
  const formulaKey = `${medio}_${objetivo}`
  const formula = WOW_FORMULAS[formulaKey]
  if (!formula) {
    return NextResponse.json(
      { error: 'Combinación medio/objetivo no válida' },
      { status: 400 }
    )
  }

  // ── 5. Generar signed URL para OpenAI ────────────────────
  const pathMatch = image_url.match(/\/object\/(?:public|sign)\/ad-images\/(.+)/)
  if (!pathMatch) {
    return NextResponse.json({ error: 'image_url con formato no reconocido.' }, { status: 400 })
  }
  const filePath = pathMatch[1].split('?')[0]

  const { data: signedData } = await createAdminClient()
    .storage
    .from('ad-images')
    .createSignedUrl(filePath, 60)

  if (!signedData?.signedUrl) {
    return NextResponse.json({ error: 'No se pudo generar signed URL para el archivo.' }, { status: 500 })
  }

  // Un guion (txt/pdf/docx/doc) no es una imagen — se extrae su texto y se
  // manda como texto al modelo en vez de un content block de imagen.
  let input: CreativeInput
  const scriptExtension = getScriptExtension(filePath)
  if (scriptExtension) {
    const fileRes = await fetch(signedData.signedUrl)
    if (!fileRes.ok) {
      return NextResponse.json({ error: 'No se pudo leer el guion.' }, { status: 500 })
    }
    const buffer = Buffer.from(await fileRes.arrayBuffer())
    let extracted: string
    try {
      extracted = await extractScriptText(buffer, scriptExtension)
    } catch {
      return NextResponse.json({ error: 'No se pudo extraer el texto del guion. Verifica que el archivo no esté dañado.' }, { status: 500 })
    }
    // ponytail: cap a 8000 caracteres — evita costos/tokens disparados con guiones enormes
    input = { kind: 'text', content: extracted.slice(0, 8000) }
  } else {
    input = { kind: 'image', url: signedData.signedUrl }
  }

  // ── 6. Llamar al proveedor de IA (A/B con respaldo) ───────
  // Se elige un proveedor al azar (A/B). Si falla por cualquier motivo
  // (caída, límite de uso, modelo apagado, rechazo o JSON inválido tras
  // reintentos), el análisis se intenta una vez con el otro proveedor antes
  // de responder error. Lo que se haya gastado en el intento fallido se suma
  // al costo de la evaluación.
  const systemPrompt = buildSystemPrompt(medio, objetivo, formula, genero, edad, nse, input.kind === 'text')
  const primaryProvider: AIProvider = Math.random() < 0.5 ? 'openai' : 'claude'
  const fallbackProvider: AIProvider = primaryProvider === 'openai' ? 'claude' : 'openai'
  const callProvider = (p: AIProvider) =>
    p === 'openai' ? callOpenAI(systemPrompt, input) : callClaude(systemPrompt, input)

  let provider: AIProvider = primaryProvider
  let result: AIProviderResult
  let failedAttemptCostUsd = 0
  let fallbackFrom: AIProvider | null = null
  try {
    result = await callProvider(primaryProvider)
  } catch (primaryErr) {
    logProviderFailure(primaryProvider, primaryErr)
    failedAttemptCostUsd += failedCostUsd(primaryErr)
    provider = fallbackProvider
    fallbackFrom = primaryProvider
    try {
      result = await callProvider(fallbackProvider)
    } catch (fallbackErr) {
      logProviderFailure(fallbackProvider, fallbackErr)
      return NextResponse.json(
        { error: 'El análisis falló, intenta de nuevo.' },
        { status: 502 }
      )
    }
  }

  // ── 7. Target Fit Multiplier (WTM 3.1) ────────────────────
  // El WOW Base Score (medio × objetivo) viene del modelo; el ajuste por
  // target es una tabla determinística, así que se calcula en servidor
  // en vez de confiar en la aritmética del modelo.
  const wowBaseScore = result.score
  const targetFitScore = calcTargetFitScore({
    tono: result.targetFit.tono,
    codigoVisual: result.targetFit.codigo_visual,
    legibilidad: result.targetFit.legibilidad,
    motivador: result.targetFit.motivador_psicologico,
    culturalRelevancia: result.targetFit.relevancia_cultural,
  })
  const wtm = calcWTM(targetFitScore)
  const wowFinal = calcWowFinal(wowBaseScore, wtm)

  // ── 7.5 Generar imagen de la sugerencia alternativa ───────
  // Solo para piezas visuales — un guion ya reescribe el texto alternativo
  // completo, no hay nada que generar. Si la generación falla, el análisis
  // principal sigue adelante sin imagen (no es un paso crítico del flujo).
  let altImagePath: string | null = null
  let altImageCostUsd = 0
  if (input.kind !== 'text') {
    try {
      const img = await generateAlternativeImage(result.raw.sugerencia_alternativa)
      const path = `${company.id}/${user.id}/alt-${Date.now()}.png`
      const { error: altUploadError } = await createAdminClient()
        .storage
        .from('ad-images')
        .upload(path, Buffer.from(img.base64, 'base64'), { contentType: 'image/png', upsert: false })

      if (altUploadError) {
        console.error('[analyze] alt image upload error:', altUploadError.message)
      } else {
        altImagePath = path
        altImageCostUsd = img.costUsd
      }
    } catch (err) {
      console.error('[analyze] alt image generation failed:', err instanceof Error ? err.message : err)
    }
  }
  const totalCostUsd = result.costUsd != null ? result.costUsd + altImageCostUsd + failedAttemptCostUsd : null

  // ── 8. Guardar en evaluations ─────────────────────────────
  const { data: evaluation, error: dbError } = await createAdminClient()
    .from('evaluations')
    .insert({
      company_id: company.id,
      profile_id: user.id,
      image_url,
      medio,
      objetivo,
      provider,
      cost_usd: totalCostUsd,
      score_overall: Math.round(wowFinal),
      scores_detail: result.breakdown,
      feedback_json: {
        veredicto: result.raw.veredicto,
        fortalezas: result.raw.fortalezas,
        oportunidades: result.raw.oportunidades,
        sugerencia_alternativa: result.raw.sugerencia_alternativa,
        sugerencia_alternativa_imagen_path: altImagePath,
        genero,
        edad,
        nse,
        wow_base_score: wowBaseScore,
        target_fit: { dimensiones: result.targetFit, score: targetFitScore, wtm },
        tokens: { input: result.inputTokens, output: result.outputTokens },
        model: result.model,
        fallback_from: fallbackFrom,
      },
    })
    .select('id, created_at')
    .single()

  if (dbError) {
    console.error('[analyze] db insert error:', dbError.message)
  }

  // ── Descontar crédito ─────────────────────────────────────
  const updateData: Record<string, unknown> = {}
  if (consumeType === 'trial') {
    updateData.trial_credits = company.trial_credits - 1
    updateData.trial_used = true
  } else {
    updateData.monthly_credits = currentMonthlyCredits - 1
  }

  await createAdminClient()
    .from('companies')
    .update(updateData)
    .eq('id', company.id)

  // ── 9. Responder (sin system prompt ni ponderaciones) ─────
  return NextResponse.json({
    id: evaluation?.id ?? null,
    medio,
    objetivo,
    genero,
    edad,
    nse,
    provider,
    wow_score: wowFinal,
    wow_base_score: wowBaseScore,
    dimensiones: result.breakdown,
    target_fit: { dimensiones: result.targetFit, score: targetFitScore, wtm },
    fortalezas: result.raw.fortalezas,
    oportunidades: result.raw.oportunidades,
    veredicto: result.raw.veredicto,
    sugerencia_alternativa: result.raw.sugerencia_alternativa,
    sugerencia_alternativa_imagen_path: altImagePath,
    // Costo/tokens: solo se exponen a admins — es información operativa interna.
    ...(profile.is_admin
      ? { tokens: { input: result.inputTokens, output: result.outputTokens }, cost_usd: totalCostUsd }
      : {}),
    image_url,
    created_at: evaluation?.created_at ?? new Date().toISOString(),
  })
}
