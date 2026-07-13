-- =====================================================
-- Fase 52 Plano 03: Idempotency cross-provider (P0-3)
--
-- Objetivo: garantir que mesmo provider_message_id nao seja inserido
-- duas vezes na mesma conversa. Ultima trincheira de defense-in-depth
-- contra race conditions entre webhook concorrentes (Gupshup,
-- UazAPI, WhatsApp Cloud, Instagram).
--
-- Camadas:
--  1) Advisory lock pre-insert no edge function (preempt)
--  2) ON CONFLICT DO NOTHING via PostgREST upsert (esta migration)
--  3) Helper SQL try_advisory_lock_message (esta migration)
--
-- HISTORICO: O index UNIQUE `idx_messages_provider_id_unique` ja existia
-- desde a Fase 30 (migration 20260410000003_soft_delete_chat.sql) com
-- escopo (conversation_id, provider_message_id). Esta migration:
--   1. Reafirma o index (idempotente via IF NOT EXISTS)
--   2. Adiciona COMMENT documentando o uso pela Fase 52-03
--   3. Cria helper SQL `try_advisory_lock_message`
--
-- Decisao de escopo (conversation_id vs org_id):
--   - Race condition motivadora: 2 POSTs do mesmo provider_message_id
--     do mesmo webhook → mesmo sender → mesma conversation_id → o index
--     existente JA resolve.
--   - Colisao cross-conversation intra-org com mesmo provider_message_id
--     e astronomicamente improvavel (UUIDs Gupshup/Cloud/UAZ).
--   - DROP+CREATE pra trocar escopo abriria janela de race sem ganho real.
--
-- Truths:
--  - idx_messages_provider_id_unique UNIQUE (conversation_id, provider_message_id)
--    WHERE provider_message_id IS NOT NULL existe em prod
--  - public.try_advisory_lock_message(text) RETURNS boolean disponivel
--    pra service_role chamar via supabase.rpc()
--  - 2 POSTs simultaneos com mesmo provider_message_id criam 1 row
--
-- Audit pre-migration (rodado 2026-05-15): zero duplicatas existentes
-- em (org_id, provider_message_id) e em (conversation_id, provider_message_id).
-- =====================================================

-- supabase migration: no-transaction
-- (CREATE INDEX CONCURRENTLY nao pode rodar dentro de transacao;
--  supabase CLI respeita este flag no header.)

-- ---------------------------------------------------------------
-- Step 1: UNIQUE INDEX CONCURRENTLY (idempotente, ja existe desde Fase 30)
-- ---------------------------------------------------------------
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_provider_id_unique
  ON public.messages_crmecoup (conversation_id, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

COMMENT ON INDEX public.idx_messages_provider_id_unique IS
  'Fase 52-03: idempotency cross-provider (criado originalmente Fase 30). Previne insert duplicado de mesma provider_message_id na mesma conversa. Race condition de webhooks concorrentes (Gupshup/UAZ/Cloud/IG) com mesmo provider_message_id sempre tem mesma conversation_id (mesmo sender), entao este escopo resolve 100%. Ver gupshup-webhook ON CONFLICT clause + try_advisory_lock_message advisory lock.';

-- ---------------------------------------------------------------
-- Step 2: Helper SQL pra advisory lock chamavel via supabase.rpc()
-- ---------------------------------------------------------------
-- Supabase JS client nao expoe SQL raw nem `pg_try_advisory_xact_lock`
-- direto via REST. Wrapper aqui aplica hashtext + delega.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.try_advisory_lock_message(p_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- pg_try_advisory_xact_lock retorna boolean. Lock e liberado automaticamente
  -- no fim da transacao corrente (XACT). Nao precisa unlock manual.
  RETURN pg_try_advisory_xact_lock(hashtext(p_key));
END;
$$;

COMMENT ON FUNCTION public.try_advisory_lock_message(text) IS
  'Fase 52-03: helper pra advisory lock chamavel via supabase.rpc(). Retorna true se obteve lock pra esta transacao, false se outra ja segura. Usado pelo gupshup-webhook pre-insert pra evitar race condition de webhooks concorrentes com mesmo gupshup_message_id.';

REVOKE ALL ON FUNCTION public.try_advisory_lock_message(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_advisory_lock_message(text) TO service_role;

-- =====================================================
-- AUDIT MANUAL PRE-APLICACAO (rodar ANTES de db push):
-- =====================================================
-- SELECT conversation_id, provider_message_id, COUNT(*) AS dups
-- FROM public.messages_crmecoup
-- WHERE provider_message_id IS NOT NULL
-- GROUP BY 1,2
-- HAVING COUNT(*) > 1
-- ORDER BY dups DESC LIMIT 100;
--
-- Se retornar rows, executar cleanup (manter mais recente):
-- WITH dups AS (
--   SELECT id, ROW_NUMBER() OVER (
--     PARTITION BY conversation_id, provider_message_id
--     ORDER BY created_at DESC
--   ) AS rn
--   FROM public.messages_crmecoup
--   WHERE provider_message_id IS NOT NULL
-- )
-- DELETE FROM public.messages_crmecoup WHERE id IN (SELECT id FROM dups WHERE rn > 1);
--
-- Audit rodado em 2026-05-15: zero duplicatas existentes. Migration safe.
-- =====================================================
