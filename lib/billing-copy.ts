// Textos de cobro que la persona lee ANTES de pagar. Están en un solo lugar
// para que la página de precios, la landing y el checkout de Stripe digan lo
// mismo: cuánto, cuándo se cobra y que el cobro es automático.

export const TRIAL_DAYS = 5

function evaluationsLabel(n: number): string {
  return `${n} ${n === 1 ? 'evaluación gratis' : 'evaluaciones gratis'}`
}

// Texto bajo el botón de pago del checkout de Stripe (máx. 1200 caracteres).
// Stripe ya muestra el precio; aquí se explica la prueba y el cobro automático.
export function checkoutSubmitMessage(withTrial: boolean): string {
  return withTrial
    ? `Hoy no se te cobra nada. Tu prueba de ${TRIAL_DAYS} días empieza al confirmar. ` +
        `Al terminar, se cobra automáticamente el precio del plan cada mes hasta que canceles. ` +
        `Si cancelas antes del día ${TRIAL_DAYS} desde Mi suscripción en Wow Score, no pagas nada.`
    : 'Se cobra hoy y se renueva automáticamente cada mes hasta que canceles. ' +
        'Puedes cancelar cuando quieras desde Mi suscripción en Wow Score.'
}

// Nota bajo el botón "Suscribirme" en la página de precios del dashboard.
export function pricingNote({
  price,
  trialCredits,
  withTrial,
}: {
  price: string // p. ej. "$8 USD al mes"
  trialCredits: number
  withTrial: boolean
}): string[] {
  if (!withTrial) {
    return [
      `Se cobran ${price} hoy y se renueva automáticamente cada mes.`,
      'Cancela cuando quieras desde Mi suscripción.',
    ]
  }
  return [
    `Hoy no pagas nada: empiezas ${TRIAL_DAYS} días de prueba con ${evaluationsLabel(trialCredits)}. Se pide tarjeta.`,
    `Al terminar la prueba se cobran ${price} automáticamente, y cada mes después hasta que canceles.`,
    `Cancela antes del día ${TRIAL_DAYS} y no se te cobra nada.`,
  ]
}

// Línea bajo la tarjeta de precio de la landing.
export function landingTrialNote(price: string, trialCredits: number): string {
  return `Prueba ${TRIAL_DAYS} días con ${evaluationsLabel(trialCredits)}. Después, ${price} con cobro automático. Cancela cuando quieras.`
}
