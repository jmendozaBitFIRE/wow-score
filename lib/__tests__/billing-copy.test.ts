import { describe, it, expect } from 'vitest'
import { checkoutSubmitMessage, landingTrialNote, pricingNote } from '../billing-copy'

describe('textos de cobro antes de pagar', () => {
  it('con prueba: dice que hoy no se cobra, cuánto y que el cobro es automático', () => {
    const text = pricingNote({ price: '$8 USD al mes', trialCredits: 1, withTrial: true }).join(' ')
    expect(text).toContain('Hoy no pagas nada')
    expect(text).toContain('5 días de prueba con 1 evaluación gratis')
    expect(text).toContain('$8 USD al mes automáticamente')
    expect(text).toContain('Cancela antes del día 5')
  })

  it('sin prueba (ya la usó): dice que se cobra hoy', () => {
    const text = pricingNote({ price: '$8 USD al mes', trialCredits: 1, withTrial: false }).join(' ')
    expect(text).toContain('Se cobran $8 USD al mes hoy')
    expect(text).not.toContain('prueba')
  })

  it('plural de evaluaciones', () => {
    expect(pricingNote({ price: '$8', trialCredits: 3, withTrial: true }).join(' ')).toContain('3 evaluaciones gratis')
  })

  it('el texto del checkout de Stripe cabe en su límite y menciona el cobro automático', () => {
    for (const withTrial of [true, false]) {
      const msg = checkoutSubmitMessage(withTrial)
      expect(msg.length).toBeLessThanOrEqual(1200)
      expect(msg).toContain('automáticamente')
    }
    expect(checkoutSubmitMessage(true)).toContain('Hoy no se te cobra nada')
  })

  it('la landing menciona precio y cobro automático', () => {
    const note = landingTrialNote('$8 USD al mes', 1)
    expect(note).toContain('$8 USD al mes')
    expect(note).toContain('cobro automático')
  })
})
