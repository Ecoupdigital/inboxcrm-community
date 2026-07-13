-- ============================================================================
-- Migration: recalculate_reseller_subscriptions -- Fase 22 (Plano 22-07)
-- ============================================================================
-- Cron diario 04:00 UTC ajusta value da subscription Asaas de cada reseller
-- baseado em client count x overage (overage_per_client_cents * (count - allowance)).
-- Cron safety 23:00 UTC roda a mesma funcao como catch-up (caso primaria 04h falhou).
-- Cron 05:00 UTC suspende orgs em overdue >3 dias (churn silencioso, RESEARCH 8).
--
-- Autenticacao: vault.cron_secret via `SELECT decrypted_secret FROM vault.decrypted_secrets`
-- (mesma pattern da Fase 21 export worker + chat cleanup).
--
-- Ref: WL-22-09 / RESEARCH 4.3 + 8
-- Data: 2026-04-17
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- ========================================================================
-- FUNCAO: recalculate_reseller_subscriptions(p_window_days int DEFAULT 4)
-- ========================================================================
-- Itera resellers com subscription ativa e dispara asaas-sync
-- action=update_subscription_value pra cada um com o novo valor calculado.
--
-- Parametro p_window_days: no futuro podera filtrar por nextDueDate local;
-- hoje o Asaas nao expoe essa coluna no banco local. Por isso iteramos todos
-- os resellers active/overdue e deixamos o Asaas aplicar o novo value na
-- proxima cobranca pendente (updatePendingPayments=true).
--
-- Envelope EXCEPTION por reseller: se um reseller falhar (ex: Asaas 500),
-- proximo reseller continua. Garante que um erro pontual nao bloqueia o lote.
-- ========================================================================

CREATE OR REPLACE FUNCTION public.recalculate_reseller_subscriptions(
  p_window_days int DEFAULT 4
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_client_count bigint;
  v_new_value numeric;
  v_supabase_url text := 'https://YOUR_PROJECT_REF.supabase.co';
  v_cron_secret text;
  v_processed int := 0;
  v_failed int := 0;
  v_skipped int := 0;
BEGIN
  -- Cron secret do vault (pattern Fase 21)
  SELECT decrypted_secret INTO v_cron_secret
    FROM vault.decrypted_secrets
    WHERE name = 'cron_secret'
    LIMIT 1;

  IF v_cron_secret IS NULL THEN
    RAISE WARNING 'recalculate_reseller_subscriptions: cron_secret not found in vault; aborting';
    RETURN;
  END IF;

  -- Itera resellers com subscription Asaas ativa
  FOR r IN
    SELECT o.id AS org_id,
           o.asaas_subscription_id,
           o.billing_status,
           p.base_price_cents,
           p.client_allowance,
           p.overage_per_client_cents
      FROM public.organizations_crmecoup o
      JOIN public.plans_ecoup p ON p.id = o.plan_id
     WHERE o.org_type = 'reseller'
       AND o.asaas_subscription_id IS NOT NULL
       AND o.billing_status IN ('active', 'overdue')
  LOOP
    BEGIN
      -- Count children nao-cancelados (fonte da verdade local)
      SELECT COUNT(*)
        INTO v_client_count
        FROM public.organizations_crmecoup
        WHERE parent_org_id = r.org_id
          AND COALESCE(billing_status, '') <> 'canceled';

      -- Calcula novo valor em reais
      IF r.client_allowance IS NULL THEN
        -- Unlimited plan: sem overage, apenas base_price
        v_new_value := r.base_price_cents / 100.0;
      ELSE
        v_new_value := (
          r.base_price_cents
          + GREATEST(0, v_client_count - r.client_allowance)
            * COALESCE(r.overage_per_client_cents, 0)
        ) / 100.0;
      END IF;

      -- Skip se valor <= 0 (nao faz sentido cobrar 0 via PUT)
      IF v_new_value <= 0 THEN
        v_skipped := v_skipped + 1;
        RAISE NOTICE 'recalc skip: org=% clients=% new_value=% (nao positivo)',
          r.org_id, v_client_count, v_new_value;
        CONTINUE;
      END IF;

      -- Dispara PUT via asaas-sync action=update_subscription_value
      PERFORM net.http_post(
        url := v_supabase_url || '/functions/v1/asaas-sync',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', v_cron_secret
        ),
        body := jsonb_build_object(
          'action', 'update_subscription_value',
          'org_id', r.org_id::text,
          'new_value', v_new_value
        ),
        timeout_milliseconds := 30000
      );

      v_processed := v_processed + 1;
      RAISE NOTICE 'recalc ok: org=% clients=% allowance=% new_value=%',
        r.org_id, v_client_count, r.client_allowance, v_new_value;

    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      RAISE WARNING 'recalc failed for org=%: %', r.org_id, SQLERRM;
    END;
  END LOOP;

  RAISE NOTICE 'recalculate_reseller_subscriptions: processed=% failed=% skipped=% (window_days=%)',
    v_processed, v_failed, v_skipped, p_window_days;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_reseller_subscriptions(int)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_reseller_subscriptions(int)
  TO service_role;

COMMENT ON FUNCTION public.recalculate_reseller_subscriptions(int) IS
  'Fase 22-07: recalcula value da subscription Asaas de cada reseller baseado em client_count vs allowance. Chama asaas-sync action=update_subscription_value via pg_net. Idempotente (Asaas PUT e idempotente com updatePendingPayments=true). Envelope EXCEPTION por reseller.';

-- ========================================================================
-- FUNCAO: suspend_overdue_resellers()
-- ========================================================================
-- Marca billing_status='suspended' em orgs que estao em 'overdue' ha >3 dias.
-- Usa audit_log_crmecoup pra datar a transicao -> overdue (ultima).
--
-- diff_json estrutura (Fase 21-04 trigger):
--   {"billing_status": {"from": "active", "to": "overdue"}}
--
-- Nao suspende se a org ja saiu de overdue (protege contra falsos positivos).
-- ========================================================================

CREATE OR REPLACE FUNCTION public.suspend_overdue_resellers()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count int;
BEGIN
  WITH overdue_transitions AS (
    -- Ultima transicao -> 'overdue' por org, mais antiga que 3 dias
    SELECT al.record_id::uuid AS org_id,
           max(al.created_at) AS last_overdue_at
      FROM public.audit_log_crmecoup al
      WHERE al.table_name = 'organizations_crmecoup'
        AND al.action = 'UPDATE'
        AND al.diff_json ? 'billing_status'
        AND (al.diff_json->'billing_status'->>'to') = 'overdue'
      GROUP BY al.record_id
  )
  UPDATE public.organizations_crmecoup o
     SET billing_status = 'suspended'
    FROM overdue_transitions ot
   WHERE o.id = ot.org_id
     AND o.billing_status = 'overdue'
     AND ot.last_overdue_at < now() - interval '3 days';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'suspend_overdue_resellers: suspended % orgs', v_count;

EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'suspend_overdue_resellers failed: %', SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.suspend_overdue_resellers()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.suspend_overdue_resellers()
  TO service_role;

COMMENT ON FUNCTION public.suspend_overdue_resellers() IS
  'Fase 22-07: suspende orgs em overdue ha >3 dias via audit_log_crmecoup. RESEARCH 8: previne churn silencioso.';

-- ========================================================================
-- CRON JOBS (idempotente)
-- ========================================================================

DO $$
BEGIN
  PERFORM cron.unschedule('recalc-reseller-subs-primary')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'recalc-reseller-subs-primary');
  PERFORM cron.unschedule('recalc-reseller-subs-safety')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'recalc-reseller-subs-safety');
  PERFORM cron.unschedule('suspend-overdue-resellers')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'suspend-overdue-resellers');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- Primary: 04:00 UTC diario (window default = 4 dias)
SELECT cron.schedule(
  'recalc-reseller-subs-primary',
  '0 4 * * *',
  $$SELECT public.recalculate_reseller_subscriptions(4)$$
);

-- Safety: 23:00 UTC diario (vespera catch-up, window = 1 dia)
SELECT cron.schedule(
  'recalc-reseller-subs-safety',
  '0 23 * * *',
  $$SELECT public.recalculate_reseller_subscriptions(1)$$
);

-- Suspend: 05:00 UTC diario (roda apos o recalc primary)
SELECT cron.schedule(
  'suspend-overdue-resellers',
  '0 5 * * *',
  $$SELECT public.suspend_overdue_resellers()$$
);

-- ========================================================================
-- POST-CHECK FAIL-FAST
-- ========================================================================

DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*)
    INTO v_count
    FROM cron.job
   WHERE jobname IN (
           'recalc-reseller-subs-primary',
           'recalc-reseller-subs-safety',
           'suspend-overdue-resellers'
         )
     AND active = true;

  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Post-check 22-07 FAIL: esperava 3 cron jobs ativos, encontrou %', v_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE proname = 'recalculate_reseller_subscriptions'
       AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'Post-check 22-07 FAIL: funcao recalculate_reseller_subscriptions nao criada';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE proname = 'suspend_overdue_resellers'
       AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'Post-check 22-07 FAIL: funcao suspend_overdue_resellers nao criada';
  END IF;

  RAISE NOTICE 'Post-check 22-07: OK (3 cron jobs ativos + 2 funcoes criadas)';
END $$;
