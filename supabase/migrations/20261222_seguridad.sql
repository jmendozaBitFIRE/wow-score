-- ============================================================
-- Correcciones de la auditoría de seguridad (2026-12-22)
-- Correr en Supabase → SQL Editor ANTES de hacer merge del pull request.
-- Es seguro correrlo dos veces: todo usa IF EXISTS / IF NOT EXISTS /
-- CREATE OR REPLACE, y va dentro de una transacción (si algo falla, no
-- se aplica nada).
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- C1. Eliminar set_admin: cualquiera podía llamarla por la API y
--     volverse administrador. Para dar admin, usar el SQL Editor:
--     UPDATE profiles SET is_admin = true WHERE email = '...';
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_admin(uuid, boolean);

-- Que las funciones nuevas NO sean ejecutables por cualquiera por defecto.
-- (Postgres da EXECUTE a PUBLIC y Supabase a anon/authenticated.) Si en el
-- futuro una función sí debe poder llamarla un usuario, darle
-- GRANT EXECUTE ... TO authenticated de forma explícita.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- ------------------------------------------------------------
-- A4. Los análisis "públicos" ya no se pueden listar con la llave anon.
--     "Público" = quien tenga el enlace (/share/[id] usa el servidor).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "evaluations_select" ON public.evaluations;
CREATE POLICY "evaluations_select" ON public.evaluations
  FOR SELECT TO authenticated USING (
    profile_id = auth.uid()
    OR (visibility = 'company' AND company_id = public.get_my_company_id())
    OR (visibility = 'team' AND shared_team_id IN (
          SELECT team_id FROM public.team_members WHERE profile_id = auth.uid()))
  );

-- El navegador sin sesión no necesita leer ni escribir ninguna tabla.
REVOKE ALL ON public.companies, public.profiles, public.evaluations,
              public.evaluation_ratings, public.plan_prices,
              public.teams, public.team_members
  FROM anon;

-- ------------------------------------------------------------
-- A3. Créditos: descuento atómico antes de llamar a la IA y devolución si
--     el análisis falla. Solo los llama el servidor (service_role).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_credit(p_company uuid)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_kind text;
BEGIN
  UPDATE companies
     SET trial_credits = trial_credits - 1, trial_used = true
   WHERE id = p_company AND trial_credits > 0
  RETURNING 'trial' INTO v_kind;

  IF v_kind IS NULL THEN
    UPDATE companies
       SET monthly_credits = monthly_credits - 1
     WHERE id = p_company AND monthly_credits > 0
    RETURNING 'monthly' INTO v_kind;
  END IF;

  RETURN v_kind; -- NULL = sin créditos
END;
$$;

CREATE OR REPLACE FUNCTION public.refund_credit(p_company uuid, p_kind text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF p_kind = 'trial' THEN
    UPDATE companies SET trial_credits = trial_credits + 1 WHERE id = p_company;
  ELSIF p_kind = 'monthly' THEN
    UPDATE companies SET monthly_credits = monthly_credits + 1 WHERE id = p_company;
  END IF;
END;
$$;

-- A3. Límite de peticiones por usuario (ventana fija), compartido entre
--     todas las instancias del servidor.
CREATE TABLE IF NOT EXISTS public.rate_limits (
  key          text        NOT NULL,
  window_start timestamptz NOT NULL,
  count        int         NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY; -- sin políticas: nadie por la API
REVOKE ALL ON public.rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_rate_limit(p_key text, p_max int, p_window_seconds int)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_window timestamptz :=
    to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_count int;
BEGIN
  INSERT INTO rate_limits (key, window_start, count)
  VALUES (p_key, v_window, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
  RETURNING count INTO v_count;

  -- Limpieza ocasional de ventanas viejas (1 de cada ~100 llamadas).
  IF random() < 0.01 THEN
    DELETE FROM rate_limits WHERE window_start < now() - interval '1 day';
  END IF;

  RETURN v_count <= p_max;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_credit(uuid)              FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refund_credit(uuid, text)         FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, int, int)  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.consume_credit(uuid)              TO service_role;
GRANT  EXECUTE ON FUNCTION public.refund_credit(uuid, text)         TO service_role;
GRANT  EXECUTE ON FUNCTION public.check_rate_limit(text, int, int)  TO service_role;

-- ------------------------------------------------------------
-- B4. Calificaciones: una por usuario y análisis, y solo de análisis que
--     el usuario puede ver dentro de su empresa.
-- ------------------------------------------------------------
-- Si ya hay duplicados, se conserva la calificación más reciente.
DELETE FROM public.evaluation_ratings a
USING public.evaluation_ratings b
WHERE a.evaluation_id = b.evaluation_id
  AND a.user_id = b.user_id
  AND (a.created_at, a.id) < (b.created_at, b.id);

CREATE UNIQUE INDEX IF NOT EXISTS evaluation_ratings_evaluation_user_key
  ON public.evaluation_ratings (evaluation_id, user_id);

DROP POLICY IF EXISTS "evaluation_ratings_insert" ON public.evaluation_ratings;
CREATE POLICY "evaluation_ratings_insert" ON public.evaluation_ratings
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND company_id = public.get_my_company_id()
    AND EXISTS (
      SELECT 1 FROM public.evaluations e
      WHERE e.id = evaluation_id AND e.company_id = public.get_my_company_id()
    )
  );

COMMIT;

-- ------------------------------------------------------------
-- Verificación (solo lectura). Correr después; todo debe salir como se indica.
-- ------------------------------------------------------------
-- 1) set_admin ya no existe → 0 filas:
--    SELECT proname FROM pg_proc WHERE proname = 'set_admin';
-- 2) Funciones nuevas solo para el servidor → anon y authenticated en false:
--    SELECT p.proname,
--           has_function_privilege('anon', p.oid, 'execute')          AS anon,
--           has_function_privilege('authenticated', p.oid, 'execute') AS authenticated
--    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proname IN ('consume_credit','refund_credit','check_rate_limit');
-- 3) Quién es admin hoy (revisar que solo estén las cuentas esperadas):
--    SELECT id, email, is_admin, created_at FROM profiles WHERE is_admin;
