// Regla única de contraseña para registro, recuperación y cambio de contraseña.
// Debe coincidir con Supabase → Authentication → Providers → Email → Minimum password length.
export const MIN_PASSWORD_LENGTH = 8
export const PASSWORD_TOO_SHORT = `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
