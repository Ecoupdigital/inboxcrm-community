-- ============================================================================
-- Migration 23-06: cancel_at_period_end + graceful cancellation cron
-- ============================================================================
-- Flag pra cancelamento graceful (end-of-cycle) + novo cron diario
-- que processa orgs com cancel_at_period_end=true e marca billing_status=canceled
-- quando o ciclo termina sem PAYMENT_CONFIRMED recente.
--
-- Estrategia V1 (simples e segura):
--   - UI/Edge Function asaas-plan-change seta cancel_at_period_end=true.
--   - Nao mexemos com o Asaas (sem PUT/DELETE). Subscription permanece ACTIVE.
--   - Reseller paga a ultima cobranca normalmente.
--   - Se ate 32d (1 ciclo + buffer de 2d) nao houver PAYMENT_CONFIRMED/RECEIVED,
--     cron marca billing_status=canceled (ciclo terminou sem pagamento).
--   - Reseller pode reativar antes do fim do ciclo zerando o flag (asaas-plan-change
--     action=upgrade/downgrade zera + cron nao toca mais).
--
-- Cron schedule: 05:30 UTC (apos suspend-overdue-resellers 05:00 UTC, evita race).
--
-- Ref: WL-23-06 / CONTEXT.md decisao plan change graceful cancel
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Coluna cancel_at_period_end
-- ---------------------------------------------------------------------------
ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.organizations_crmecoup.cancel_at_period_end IS
  'Fase 23-06: quando true + ciclo vence sem PAYMENT_CONFIRMED/RECEIVED nos '
  'ultimos 32d, cron process_graceful_cancellations marca billing_status=canceled. '
  'Reseller pode zerar (via upgrade/downgrade em asaas-plan-change) antes do fim '
  'do ciclo pra reativar sem interacao com Asaas.';

-- Partial index pra cron consultar so orgs relevantes
CREATE INDEX IF NOT EXISTS idx_organizations_cancel_at_period_end
  ON public.organizations_crmecoup (cancel_at_period_end)
  WHERE cancel_at_period_end = true;

-- ---------------------------------------------------------------------------
-- 2. Funcao: process_graceful_cancellations()
-- ---------------------------------------------------------------------------
-- Marca billing_status='canceled' em orgs com:
--   - cancel_at_period_end = true
--   - billing_status IN ('active', 'overdue', 'suspended')
--   - SEM PAYMENT_CONFIRMED ou PAYMENT_RECEIVED nos ultimos 32 dias
--     (assume ciclo mensal + 2 dias buffer pra recebimento)
--
-- Orgs sem eventos de pagamento (ex: nunca pagaram) + flag setada tambem sao
-- marcadas (conta como ciclo vencido por default).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.process_graceful_cancellations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count int := 0;
BEGIN
  UPDATE public.organizations_crmecoup o
     SET billing_status = 'canceled'
   WHERE o.cancel_at_period_end = true
     AND o.billing_status IN ('active', 'overdue', 'suspended')
     AND NOT EXISTS (
       SELECT 1
         FROM public.asaas_webhook_events_crmecoup we
        WHERE we.org_id = o.id
          AND we.event IN ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED')
          AND we.received_at > NOW() - INTERVAL '32 days'
     );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'process_graceful_cancellations: canceled % orgs', v_count;

EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'process_graceful_cancellations failed: %', SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.process_graceful_cancellations()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_graceful_cancellations()
  TO service_role;

COMMENT ON FUNCTION public.process_graceful_cancellations() IS
  'Fase 23-06: marca billing_status=canceled em orgs com cancel_at_period_end=true '
  'cujo ciclo venceu sem PAYMENT_CONFIRMED/RECEIVED nos ultimos 32d. Runs 05:30 UTC diario.';

-- ---------------------------------------------------------------------------
-- 3. Cron job: graceful-cancel-resellers @ 05:30 UTC diario
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'graceful-cancel-resellers') THEN
    PERFORM cron.unschedule('graceful-cancel-resellers');
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

SELECT cron.schedule(
  'graceful-cancel-resellers',
  '30 5 * * *',
  $$SELECT public.process_graceful_cancellations()$$
);

-- ---------------------------------------------------------------------------
-- POST-CHECK FAIL-FAST
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_count int;
BEGIN
  -- coluna
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'organizations_crmecoup'
       AND column_name = 'cancel_at_period_end'
  ) THEN
    RAISE EXCEPTION 'Post-check 23-06 FAIL: coluna cancel_at_period_end nao criada';
  END IF;

  -- index
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = 'public'
       AND indexname = 'idx_organizations_cancel_at_period_end'
  ) THEN
    RAISE EXCEPTION 'Post-check 23-06 FAIL: index idx_organizations_cancel_at_period_end nao criado';
  END IF;

  -- funcao
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE proname = 'process_graceful_cancellations'
       AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'Post-check 23-06 FAIL: funcao process_graceful_cancellations nao criada';
  END IF;

  -- cron
  SELECT count(*) INTO v_count
    FROM cron.job
   WHERE jobname = 'graceful-cancel-resellers'
     AND active = true;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Post-check 23-06 FAIL: cron graceful-cancel-resellers nao ativo (count=%)', v_count;
  END IF;

  RAISE NOTICE 'Post-check 23-06: OK (coluna + index + funcao + cron ativos)';
END $$;

COMMIT;
