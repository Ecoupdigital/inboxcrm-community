-- =====================================================
-- Fase 53 Plano 03: Advisory lock 64-bit (P2-A)
--
-- Objetivo: trocar `hashtext(p_key)` int4 (32-bit) por
-- `hashtextextended(p_key, 0)` int8 (64-bit). Em escala alta
-- (milhares de webhooks/s) o espaco int4 (~4 bilhoes) tem
-- probabilidade nao-trivial de collision falsa-positiva
-- bloqueando request legitimo.
--
-- Truths:
--  - try_advisory_lock_message retorna boolean igual
--  - GRANT EXECUTE TO service_role mantido
--  - Schema compatible: pg_try_advisory_xact_lock(bigint) e
--    overload nativo do Postgres (hashtextextended retorna int8)
--
-- Compatibilidade: REPLACE FUNCTION mantem signature publica
-- (boolean RETURNS, single text param). Edge fns que chamam
-- via supabase.rpc('try_advisory_lock_message', {p_key:...})
-- continuam funcionando sem redeploy.
--
-- Audit: hashtextextended(text, int8) existe desde Postgres 11.
-- =====================================================

CREATE OR REPLACE FUNCTION public.try_advisory_lock_message(p_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- hashtextextended retorna int8 (64-bit). Seed=0 (determinismo cross-instance).
  -- pg_try_advisory_xact_lock tem overload (bigint) — match nativo.
  -- Lock liberado automaticamente no fim da XACT corrente.
  RETURN pg_try_advisory_xact_lock(hashtextextended(p_key, 0));
END;
$$;

COMMENT ON FUNCTION public.try_advisory_lock_message(text) IS
  'Fase 53-03: upgrade pra hashtextextended 64-bit (era hashtext int4). Probabilidade de collision falsa-positiva passa de ~1 em 4B (int4) pra ~1 em 18 quintilhoes (int8). Usado por gupshup-webhook pre-insert pra evitar race condition de webhooks concorrentes com mesmo gupshup_message_id.';

-- GRANT mantido (REPLACE FUNCTION preserva grants existentes mas explicito por seguranca)
REVOKE ALL ON FUNCTION public.try_advisory_lock_message(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_advisory_lock_message(text) TO service_role;

-- =====================================================
-- VERIFICACAO POS-MIGRATION:
-- =====================================================
-- SELECT prosrc FROM pg_proc WHERE proname='try_advisory_lock_message';
--   -> deve conter 'hashtextextended'
-- SELECT public.try_advisory_lock_message('test-key-53-03');
--   -> deve retornar true (1a chamada)
-- =====================================================
