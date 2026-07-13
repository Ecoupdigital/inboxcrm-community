-- ============================================================================
-- 20260512200001_fix_cron_functions_org_scoped.sql — Fase 34 Plano 34-04
-- ============================================================================
-- Reescreve 4 functions cron + 1 job inline pra iterar por org com logging
-- per-tenant, fechando gap P0 #4 do discovery RLS multi-persona (11-cron-audit).
--
-- Functions afetadas:
--   1. purge_assignment_log_old()       — DELETE assignment_log_crmecoup
--   2. retry_stuck_executions()         — UPDATE/dispatch automation_executions
--   3. cleanup_expired_memberships()    — DELETE memberships_crmecoup
--   4. reassign_stale_conversations()   — UPDATE conversations_crmecoup
--   5. unsnooze_due_conversations()     — NEW (substitui job inline)
--
-- Comportamento funcional preservado byte-a-byte; mudanca: cada DML agora
-- envelopada em loop por organizacao + filtro explicito `org_id = o.id` + retorno
-- jsonb com totals + per-org breakdown.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- DROPs necessarios: mudanca de return type (int -> jsonb) nao e suportada por
-- CREATE OR REPLACE. retry_stuck_executions ja era jsonb, dispensa drop.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.purge_assignment_log_old();
DROP FUNCTION IF EXISTS public.cleanup_expired_memberships();
DROP FUNCTION IF EXISTS public.reassign_stale_conversations();

-- ----------------------------------------------------------------------------
-- 1) purge_assignment_log_old — retorna jsonb (era int)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_assignment_log_old()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o RECORD;
  total_deleted bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_deleted bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    DELETE FROM assignment_log_crmecoup
     WHERE org_id = o.id
       AND assigned_at < NOW() - INTERVAL '90 days';
    GET DIAGNOSTICS org_deleted = ROW_COUNT;
    IF org_deleted > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_deleted);
      total_deleted := total_deleted + org_deleted;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_deleted,
    'per_org', per_org,
    'ts', now()
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 2) retry_stuck_executions — preserva logica original (dispatch + failed),
--    agora envelopada por org pra rastreabilidade
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.retry_stuck_executions()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o RECORD;
  v_exec RECORD;
  v_max_retries int := 5;
  total_retried bigint := 0;
  total_failed bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_retried bigint;
  org_failed bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    org_retried := 0;
    org_failed := 0;

    -- Pendings com >2min e <max retries — provavelmente vitimas de 503 transitorio
    FOR v_exec IN
      SELECT id, automation_id, trigger_data, context_data, retry_count
        FROM automation_executions_crmecoup
       WHERE org_id = o.id
         AND status = 'pending'
         AND started_at < now() - interval '2 minutes'
         AND retry_count < v_max_retries
       ORDER BY started_at
       LIMIT 50
       FOR UPDATE SKIP LOCKED
    LOOP
      UPDATE automation_executions_crmecoup
         SET retry_count = retry_count + 1, last_retry_at = now()
       WHERE id = v_exec.id
         AND org_id = o.id;

      BEGIN
        PERFORM call_automation_executor_simple(
          v_exec.automation_id,
          v_exec.id,
          coalesce(v_exec.trigger_data, '{}'::jsonb),
          coalesce(v_exec.context_data, '{}'::jsonb)
        );
        org_retried := org_retried + 1;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING '[retry_stuck_executions] retry failed for % (org=%): %', v_exec.id, o.id, SQLERRM;
      END;
    END LOOP;

    -- Marca pendings que esgotaram retries como failed
    UPDATE automation_executions_crmecoup
       SET status = 'failed',
           error_message = coalesce(error_message, '') ||
             format('[retry_stuck_executions] gave up after %s retries', retry_count),
           completed_at = now()
     WHERE org_id = o.id
       AND status = 'pending'
       AND started_at < now() - interval '15 minutes'
       AND retry_count >= v_max_retries;
    GET DIAGNOSTICS org_failed = ROW_COUNT;

    IF org_retried > 0 OR org_failed > 0 THEN
      per_org := per_org || jsonb_build_object(
        o.id::text,
        jsonb_build_object('retried', org_retried, 'failed', org_failed)
      );
      total_retried := total_retried + org_retried;
      total_failed := total_failed + org_failed;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'retried', total_retried,
    'failed', total_failed,
    'per_org', per_org,
    'ts', now()
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3) cleanup_expired_memberships — retorna jsonb (era int)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_expired_memberships()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $function$
DECLARE
  o RECORD;
  total_deleted bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_deleted bigint;
  now_ms bigint;
BEGIN
  now_ms := (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT;

  -- Itera por TODAS orgs (inclusive canceladas — limpeza vale igual)
  FOR o IN SELECT id FROM public.organizations_crmecoup LOOP
    DELETE FROM public.memberships_crmecoup
     WHERE org_id = o.id
       AND expires_at IS NOT NULL
       AND expires_at < now_ms;
    GET DIAGNOSTICS org_deleted = ROW_COUNT;
    IF org_deleted > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_deleted);
      total_deleted := total_deleted + org_deleted;
      RAISE NOTICE 'cleanup_expired_memberships: org=% deleted=%', o.id, org_deleted;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_deleted,
    'per_org', per_org,
    'ts', now()
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 4) reassign_stale_conversations — itera por org, preserva 2 casos (A e B)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reassign_stale_conversations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o RECORD;
  v_conv RECORD;
  v_channel_type TEXT;
  v_stale_minutes int;
  total_reassigned bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_reassigned bigint;
BEGIN
  FOR o IN
    SELECT id, stale_reassign_minutes, auto_assign_enabled
      FROM organizations_crmecoup
     WHERE billing_status IS DISTINCT FROM 'canceled'
       AND auto_assign_enabled = true
  LOOP
    org_reassigned := 0;
    v_stale_minutes := o.stale_reassign_minutes;

    -- Caso A: conversas atribuidas, ultima mensagem do contato,
    --         sem resposta do atendente ha mais de stale_reassign_minutes
    IF v_stale_minutes IS NOT NULL AND v_stale_minutes > 0 THEN
      FOR v_conv IN
        SELECT c.id, c.channel_id
          FROM conversations_crmecoup c
         WHERE c.org_id = o.id
           AND c.assignee_id IS NOT NULL
           AND c.last_message_from = 'contact'
           AND c.last_attendant_message_at IS NOT NULL
           AND c.last_attendant_message_at < NOW() - (v_stale_minutes * INTERVAL '1 minute')
           AND c.status = 'open'
         LIMIT 100
      LOOP
        SELECT type INTO v_channel_type
          FROM channels_crmecoup
         WHERE id = v_conv.channel_id
           AND org_id = o.id;

        UPDATE conversations_crmecoup
           SET assignee_id = NULL
         WHERE id = v_conv.id
           AND org_id = o.id;

        PERFORM assign_next_attendant(o.id, v_conv.id, v_channel_type, 'stale_reassign');
        org_reassigned := org_reassigned + 1;
      END LOOP;
    END IF;

    -- Caso B: conversas com IA temporaria por falta de atendente
    FOR v_conv IN
      SELECT c.id, c.channel_id
        FROM conversations_crmecoup c
       WHERE c.org_id = o.id
         AND c.temporarily_ai_due_to_no_attendant = true
         AND c.status = 'open'
       LIMIT 100
    LOOP
      SELECT type INTO v_channel_type
        FROM channels_crmecoup
       WHERE id = v_conv.channel_id
         AND org_id = o.id;

      PERFORM assign_next_attendant(o.id, v_conv.id, v_channel_type, 'stale_reassign');
      org_reassigned := org_reassigned + 1;
    END LOOP;

    IF org_reassigned > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_reassigned);
      total_reassigned := total_reassigned + org_reassigned;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_reassigned,
    'per_org', per_org,
    'ts', now()
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 5) unsnooze_due_conversations — NOVA function pra substituir job inline
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unsnooze_due_conversations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o RECORD;
  total_unsnoozed bigint := 0;
  per_org jsonb := '{}'::jsonb;
  org_unsnoozed bigint;
BEGIN
  FOR o IN
    SELECT id FROM organizations_crmecoup
    WHERE billing_status IS DISTINCT FROM 'canceled'
  LOOP
    UPDATE conversations_crmecoup
       SET status = 'open',
           snoozed_until = NULL,
           updated_at = now()
     WHERE org_id = o.id
       AND status = 'snoozed'
       AND snoozed_until IS NOT NULL
       AND snoozed_until <= now();
    GET DIAGNOSTICS org_unsnoozed = ROW_COUNT;
    IF org_unsnoozed > 0 THEN
      per_org := per_org || jsonb_build_object(o.id::text, org_unsnoozed);
      total_unsnoozed := total_unsnoozed + org_unsnoozed;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'total', total_unsnoozed,
    'per_org', per_org,
    'ts', now()
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- Re-agendar job unsnooze-conversations pra chamar function org-scoped
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'unsnooze-conversations') THEN
    PERFORM cron.unschedule('unsnooze-conversations');
  END IF;
  PERFORM cron.schedule(
    'unsnooze-conversations',
    '*/5 * * * *',
    $cmd$ SELECT public.unsnooze_due_conversations(); $cmd$
  );
END $$;

-- ----------------------------------------------------------------------------
-- Grants — chamadas por pg_cron (postgres role) e potencialmente service_role
-- ----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.purge_assignment_log_old()       TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.retry_stuck_executions()         TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_memberships()    TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.reassign_stale_conversations()   TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.unsnooze_due_conversations()     TO postgres, service_role;
