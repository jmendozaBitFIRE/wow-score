-- ============================================================
-- Conversiones para Google Analytics (2026-12-23)
-- Correr en Supabase → SQL Editor ANTES de hacer merge del pull request.
-- Es seguro correrlo dos veces.
--
-- El webhook de Stripe guarda aquí cada prueba iniciada y cada cobro real. El
-- panel los manda a Analytics una sola vez y los marca con sent_at. No guarda
-- nombre, correo ni tarjeta.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.analytics_conversions (
  stripe_id   text          PRIMARY KEY,           -- sub_... (prueba) o in_... (cobro)
  company_id  uuid          NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  event       text          NOT NULL CHECK (event IN ('trial_start','purchase')),
  plan_key    text,
  plan_name   text,
  value       numeric(10,2),
  currency    text,
  is_renewal  boolean       NOT NULL DEFAULT false,
  livemode    boolean       NOT NULL,              -- false = modo de prueba de Stripe
  created_at  timestamptz   NOT NULL DEFAULT now(),
  sent_at     timestamptz                          -- NULL = todavía no se manda
);

CREATE INDEX IF NOT EXISTS analytics_conversions_company_idx ON public.analytics_conversions(company_id);

-- Solo el servidor (service_role) la usa.
ALTER TABLE public.analytics_conversions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_conversions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.analytics_conversions TO service_role;

COMMIT;
