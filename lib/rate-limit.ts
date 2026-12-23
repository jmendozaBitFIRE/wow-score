import { createAdminClient } from '@/lib/supabase/admin'

// Límite de peticiones por llave (p. ej. `analyze:<user_id>`) en una ventana
// fija de N segundos. El conteo vive en Postgres (función `check_rate_limit`,
// ver supabase/migrations/20261222_seguridad.sql) para que funcione igual en
// todas las instancias serverless.
//
// Si la base de datos falla, se deja pasar la petición (y se registra el
// error): el límite protege contra abuso, pero no debe tumbar el servicio.
// El control de costos real es el descuento atómico de créditos.
export async function checkRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('check_rate_limit', {
    p_key: key,
    p_max: max,
    p_window_seconds: windowSeconds,
  })
  if (error) {
    console.error('[rate-limit] check_rate_limit falló:', error.message)
    return true
  }
  return data === true
}
