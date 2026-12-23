-- ============================================================
-- Webhook de Stripe sin duplicados (2026-12-23)
-- Correr en Supabase → SQL Editor ANTES de hacer merge del pull request.
-- Es seguro correrlo dos veces.
--
-- Stripe puede mandar el mismo evento más de una vez. El webhook guarda aquí
-- el id de cada evento antes de procesarlo; si ya estaba, lo ignora. Así un
-- invoice.paid repetido no reinicia los créditos dos veces.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  id          text        PRIMARY KEY,           -- evt_...
  type        text        NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Solo el servidor (service_role) la usa. Con RLS activo y sin políticas,
-- nadie más puede leerla ni escribirla.
ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_webhook_events FROM anon, authenticated;

COMMIT;

-- Limpieza opcional (Stripe solo reintenta hasta 3 días): se puede correr de
-- vez en cuando.
-- DELETE FROM public.stripe_webhook_events WHERE received_at < now() - interval '30 days';
