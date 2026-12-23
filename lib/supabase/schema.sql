-- ============================================================
-- 1. COMPANIES
-- ============================================================
CREATE TABLE companies (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text        NOT NULL,
  slug                 text        UNIQUE NOT NULL,
  max_members          int         NOT NULL DEFAULT 1,
  stripe_customer_id   text,
  subscription_status  text        CHECK (subscription_status IN ('active','inactive','trialing','past_due')) DEFAULT 'inactive',
  subscription_plan    text,       -- plan_key de plan_prices
  trial_credits        int         NOT NULL DEFAULT 0,
  monthly_credits      int         NOT NULL DEFAULT 0,
  credits_reset_at     timestamptz,
  trial_used           boolean     NOT NULL DEFAULT false,
  trial_end            timestamptz,
  created_at           timestamptz DEFAULT now()
);

-- ============================================================
-- 2. PROFILES
-- ============================================================
CREATE TABLE profiles (
  id          uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id  uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name   text        NOT NULL,
  email       text        NOT NULL,
  role        text        CHECK (role IN ('owner','member')) DEFAULT 'owner',
  is_admin    boolean     NOT NULL DEFAULT false,
  created_at  timestamptz DEFAULT now()
);

-- ============================================================
-- 3. EVALUATIONS
-- ============================================================
CREATE TABLE evaluations (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  profile_id    uuid        NOT NULL REFERENCES profiles(id),
  image_url     text        NOT NULL,
  medio         text        NOT NULL,
  objetivo      text        NOT NULL,
  provider      text        NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','claude')),
  cost_usd      numeric(10,6), -- estimado a partir del usage de tokens de la IA, no facturación real
  score_overall int         CHECK (score_overall BETWEEN 0 AND 100),
  scores_detail jsonb,
  feedback_json jsonb,
  visibility    text        NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','team','company','public')),
  created_at    timestamptz DEFAULT now()
  -- shared_team_id se agrega más abajo, después de CREATE TABLE teams (referencia hacia adelante)
);

-- ============================================================
-- 4. EVALUATION RATINGS
-- ============================================================
CREATE TABLE evaluation_ratings (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id  uuid        NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  company_id     uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id        uuid        NOT NULL REFERENCES profiles(id),
  rating         int         NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at     timestamptz DEFAULT now()
);

-- ============================================================
-- TEAMS (sub-grupos dentro de una compañía, ej. Marketing/Dev/Branding)
-- ============================================================
CREATE TABLE teams (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        text        NOT NULL,
  created_at  timestamptz DEFAULT now(),
  UNIQUE (company_id, name)
);

CREATE TABLE team_members (
  team_id     uuid        NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  profile_id  uuid        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at  timestamptz DEFAULT now(),
  PRIMARY KEY (team_id, profile_id)
);

-- Compartir un análisis con un equipo específico (visibility='team'). Si se
-- borra el equipo, se limpia la referencia en vez de dejarla colgada.
ALTER TABLE evaluations ADD COLUMN shared_team_id uuid REFERENCES teams(id) ON DELETE SET NULL;

-- ============================================================
-- 5. PLAN PRICES
-- ============================================================
CREATE TABLE plan_prices (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key        text          UNIQUE NOT NULL,
  display_name    text          NOT NULL,
  price_amount    numeric(10,2) NOT NULL,
  currency        text          NOT NULL DEFAULT 'usd',
  stripe_price_id text          NOT NULL,
  max_members     int           NOT NULL,
  monthly_credits int           NOT NULL DEFAULT 10,
  trial_credits   int           NOT NULL DEFAULT 1,
  is_active       boolean       NOT NULL DEFAULT true,
  livemode        boolean       NOT NULL DEFAULT false,   -- precio de Stripe en producción (true) o pruebas (false)
  billing_interval text         NOT NULL DEFAULT 'month', -- 'month' | 'year', copiado de Stripe
  updated_at      timestamptz   DEFAULT now(),
  updated_by      uuid          REFERENCES profiles(id)
);

-- Plan único. Los demás se importan desde Admin → Precios.
INSERT INTO plan_prices (plan_key, display_name, price_amount, currency, stripe_price_id, max_members, monthly_credits, trial_credits, is_active, livemode, billing_interval) VALUES
  ('wow_score_monthly', 'WOW Score', 8.00, 'usd', 'price_1UalWURz5X2GKnPhzGgxKY8U', 1, 100, 1, true, false, 'month');

-- ============================================================
-- ÍNDICES
-- ============================================================
CREATE INDEX ON profiles(company_id);
CREATE INDEX ON evaluations(company_id);
CREATE INDEX ON evaluations(profile_id);
CREATE INDEX ON evaluations(created_at DESC);
CREATE INDEX ON evaluations(visibility);
CREATE INDEX ON evaluation_ratings(evaluation_id);
CREATE INDEX ON evaluation_ratings(company_id);
CREATE UNIQUE INDEX evaluation_ratings_evaluation_user_key ON evaluation_ratings(evaluation_id, user_id);
CREATE INDEX ON teams(company_id);
CREATE INDEX ON team_members(profile_id);

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
ALTER TABLE companies          ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluations        ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_prices        ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams              ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members       ENABLE ROW LEVEL SECURITY;

-- Función para obtener el company_id sin causar ciclos infinitos (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION get_my_company_id()
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT company_id FROM profiles WHERE id = auth.uid();
$$;

-- Función para saber si es admin sin causar ciclos infinitos
CREATE OR REPLACE FUNCTION is_admin()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT is_admin FROM profiles WHERE id = auth.uid();
$$;

-- companies: el usuario lee/actualiza solo su propia company
CREATE POLICY "company_select" ON companies
  FOR SELECT USING (id = get_my_company_id());

-- profiles: el usuario ve todos los miembros de su company
CREATE POLICY "profiles_select" ON profiles
  FOR SELECT USING (company_id = get_my_company_id());

-- evaluations: el usuario ve lo suyo o lo compartido con su equipo o company.
-- Lo "público" NO se lista por la API: /share/[id] lo sirve desde el servidor.
CREATE POLICY "evaluations_select" ON evaluations
  FOR SELECT TO authenticated USING (
    profile_id = auth.uid()
    OR (visibility = 'company' AND company_id = get_my_company_id())
    OR (visibility = 'team' AND shared_team_id IN (SELECT team_id FROM team_members WHERE profile_id = auth.uid()))
  );

-- evaluations: el usuario solo inserta en su propia company
CREATE POLICY "evaluations_insert" ON evaluations
  FOR INSERT WITH CHECK (company_id = get_my_company_id());

-- evaluation_ratings: el usuario ve solo las calificaciones de su company
CREATE POLICY "evaluation_ratings_select" ON evaluation_ratings
  FOR SELECT USING (company_id = get_my_company_id());

-- evaluation_ratings: el usuario califica a su nombre, en su company, y solo
-- análisis de su company que puede ver
CREATE POLICY "evaluation_ratings_insert" ON evaluation_ratings
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND company_id = get_my_company_id()
    AND EXISTS (SELECT 1 FROM evaluations e WHERE e.id = evaluation_id AND e.company_id = get_my_company_id())
  );

-- teams/team_members: cualquiera de la compañía puede leer; las escrituras
-- pasan por Server Actions con el cliente admin (mismo patrón que profiles).
CREATE POLICY "teams_select" ON teams
  FOR SELECT USING (company_id = get_my_company_id());

CREATE POLICY "team_members_select" ON team_members
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM teams t WHERE t.id = team_members.team_id AND t.company_id = get_my_company_id())
  );

-- plan_prices: cualquier usuario autenticado puede leer
CREATE POLICY "plan_prices_select" ON plan_prices
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- plan_prices: solo admins pueden escribir
CREATE POLICY "plan_prices_insert" ON plan_prices
  FOR INSERT WITH CHECK (is_admin());

CREATE POLICY "plan_prices_update" ON plan_prices
  FOR UPDATE WITH CHECK (is_admin());

CREATE POLICY "plan_prices_delete" ON plan_prices
  FOR DELETE USING (is_admin());

-- admins policies
CREATE POLICY "company_select_admin" ON companies
  FOR SELECT USING (is_admin());

CREATE POLICY "company_update_admin" ON companies
  FOR UPDATE WITH CHECK (is_admin());

CREATE POLICY "profiles_select_admin" ON profiles
  FOR SELECT USING (is_admin());

CREATE POLICY "profiles_update_admin" ON profiles
  FOR UPDATE WITH CHECK (is_admin());

-- ============================================================
-- SEGURIDAD: funciones del servidor, límites y permisos
-- (igual que supabase/migrations/20261222_seguridad.sql)
-- ============================================================
-- No hay función para dar admin: se hace en el SQL Editor con
-- UPDATE profiles SET is_admin = true WHERE email = '...';
-- (La antigua set_admin la podía llamar cualquiera por la API.)

-- Las funciones nuevas no son ejecutables por cualquiera por defecto.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- El navegador sin sesión no lee ni escribe ninguna tabla.
REVOKE ALL ON companies, profiles, evaluations, evaluation_ratings, plan_prices, teams, team_members FROM anon;

-- Créditos: descuento atómico antes de llamar a la IA; devolución si falla.
CREATE OR REPLACE FUNCTION consume_credit(p_company uuid)
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_kind text;
BEGIN
  UPDATE companies SET trial_credits = trial_credits - 1, trial_used = true
   WHERE id = p_company AND trial_credits > 0 RETURNING 'trial' INTO v_kind;
  IF v_kind IS NULL THEN
    UPDATE companies SET monthly_credits = monthly_credits - 1
     WHERE id = p_company AND monthly_credits > 0 RETURNING 'monthly' INTO v_kind;
  END IF;
  RETURN v_kind;
END;
$$;

CREATE OR REPLACE FUNCTION refund_credit(p_company uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF p_kind = 'trial' THEN
    UPDATE companies SET trial_credits = trial_credits + 1 WHERE id = p_company;
  ELSIF p_kind = 'monthly' THEN
    UPDATE companies SET monthly_credits = monthly_credits + 1 WHERE id = p_company;
  END IF;
END;
$$;

-- Límite de peticiones por usuario (ventana fija).
CREATE TABLE rate_limits (
  key          text        NOT NULL,
  window_start timestamptz NOT NULL,
  count        int         NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO service_role;

CREATE OR REPLACE FUNCTION check_rate_limit(p_key text, p_max int, p_window_seconds int)
RETURNS boolean LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_window timestamptz := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_count int;
BEGIN
  INSERT INTO rate_limits (key, window_start, count) VALUES (p_key, v_window, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
  RETURNING count INTO v_count;
  IF random() < 0.01 THEN
    DELETE FROM rate_limits WHERE window_start < now() - interval '1 day';
  END IF;
  RETURN v_count <= p_max;
END;
$$;

REVOKE EXECUTE ON FUNCTION consume_credit(uuid)             FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION refund_credit(uuid, text)        FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION check_rate_limit(text, int, int) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION consume_credit(uuid)             TO service_role;
GRANT  EXECUTE ON FUNCTION refund_credit(uuid, text)        TO service_role;
GRANT  EXECUTE ON FUNCTION check_rate_limit(text, int, int) TO service_role;

-- Conversiones para Google Analytics
-- (igual que supabase/migrations/20261223_conversiones_analytics.sql)
CREATE TABLE analytics_conversions (
  stripe_id   text          PRIMARY KEY,
  company_id  uuid          NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  event       text          NOT NULL CHECK (event IN ('trial_start','purchase')),
  plan_key    text,
  plan_name   text,
  value       numeric(10,2),
  currency    text,
  is_renewal  boolean       NOT NULL DEFAULT false,
  livemode    boolean       NOT NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX analytics_conversions_company_idx ON analytics_conversions(company_id);
ALTER TABLE analytics_conversions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON analytics_conversions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON analytics_conversions TO service_role;

-- ============================================================
-- MIGRACIÓN PARA BD EXISTENTE
-- Copia y pega esto en el SQL Editor si ya creaste las tablas antes:
-- ============================================================
-- ALTER TABLE companies ADD COLUMN trial_credits int NOT NULL DEFAULT 0;
-- ALTER TABLE companies ADD COLUMN monthly_credits int NOT NULL DEFAULT 0;
-- ALTER TABLE companies ADD COLUMN credits_reset_at timestamptz;
-- ALTER TABLE companies ADD COLUMN trial_used boolean NOT NULL DEFAULT false;
-- ALTER TABLE plan_prices ADD COLUMN monthly_credits int NOT NULL DEFAULT 10;
-- ALTER TABLE plan_prices ADD COLUMN trial_credits int NOT NULL DEFAULT 1;
-- ALTER TABLE companies ADD COLUMN trial_end timestamptz;
-- Plan único (2026-11-17): ver supabase/migrations/20261117_plan_unico.sql
-- Seguridad (2026-12-22): ver supabase/migrations/20261222_seguridad.sql
-- Webhook de Stripe sin duplicados (2026-12-23): ver supabase/migrations/20261223_stripe_webhook_eventos.sql
-- Conversiones para Analytics (2026-12-23): ver supabase/migrations/20261223_conversiones_analytics.sql
-- ALTER TABLE evaluations ADD COLUMN provider text NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','claude'));
-- CREATE TABLE evaluation_ratings (
--   id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
--   evaluation_id  uuid        NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
--   company_id     uuid        NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
--   user_id        uuid        NOT NULL REFERENCES profiles(id),
--   rating         int         NOT NULL CHECK (rating BETWEEN 1 AND 5),
--   created_at     timestamptz DEFAULT now()
-- );
-- CREATE INDEX ON evaluation_ratings(evaluation_id);
-- CREATE INDEX ON evaluation_ratings(company_id);
-- ALTER TABLE evaluation_ratings ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY "evaluation_ratings_select" ON evaluation_ratings
--   FOR SELECT USING (company_id = get_my_company_id());
-- CREATE POLICY "evaluation_ratings_insert" ON evaluation_ratings
--   FOR INSERT WITH CHECK (company_id = get_my_company_id());

-- ============================================================
-- STORAGE BUCKETS
-- ============================================================
-- Crear bucket privado para subir imágenes si no existe
INSERT INTO storage.buckets (id, name, public) 
VALUES ('ad-images', 'ad-images', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Si tu bucket ya existía y estaba como público, corre esta línea en el SQL Editor
-- para asegurarte de que sea privado:
-- UPDATE storage.buckets SET public = false WHERE id = 'ad-images';
