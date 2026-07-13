-- Fase 85 Onda 5: varredura de execuções 'running' órfãs.
--
-- resume_paused_executions marca a execução como 'running' e limpa resume_at ANTES de disparar
-- call_automation_executor_simple (net.http_post fire-and-forget, sem timeout). Se o POST falha
-- (timeout/503/edge fora), nenhuma exceção SQL sobe → a execução fica 'running' pra sempre.
-- retry_stuck_executions só varria 'pending', então nada resgatava esses 'running' órfãos.
--
-- Fix: dentro de retry_stuck_executions (cron 1x/min), além dos 'pending', varrer 'running'
-- parados há muito tempo. Como o resume mantém current_node_id + context_snapshot, dá pra
-- RE-PAUSAR (status='paused', resume_at=now()) e o próprio resume_paused_executions redispara no
-- próximo tick. Bounded por retry_count (<5); esgotou → 'failed'.
--
-- CREATE OR REPLACE preserva GRANTs. Reconstrói a função inteira (versão viva + blocos novos).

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
  v_tmp bigint;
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

    -- Fase 85 Onda 5: 'running' órfãos (resume disparou mas o edge nunca respondeu). Re-pausa
    -- pra o resume_paused_executions redisparar. Só toca 'running' parado há >10min (execução
    -- real termina em segundos), com current_node_id (garantido pós-resume) e <max retries.
    FOR v_exec IN
      SELECT id, retry_count
        FROM automation_executions_crmecoup
       WHERE org_id = o.id
         AND status = 'running'
         AND current_node_id IS NOT NULL
         AND coalesce(last_retry_at, started_at) < now() - interval '10 minutes'
         AND retry_count < v_max_retries
       ORDER BY started_at
       LIMIT 50
       FOR UPDATE SKIP LOCKED
    LOOP
      UPDATE automation_executions_crmecoup
         SET status = 'paused',
             resume_at = now(),
             retry_count = retry_count + 1,
             last_retry_at = now()
       WHERE id = v_exec.id
         AND org_id = o.id
         AND status = 'running';
      org_retried := org_retried + 1;
    END LOOP;

    -- 'running' que esgotou retries -> failed (não fica órfão eterno)
    UPDATE automation_executions_crmecoup
       SET status = 'failed',
           error_message = coalesce(error_message, '') ||
             '[retry_stuck_executions] running orfao apos max retries',
           completed_at = now()
     WHERE org_id = o.id
       AND status = 'running'
       AND current_node_id IS NOT NULL
       AND coalesce(last_retry_at, started_at) < now() - interval '30 minutes'
       AND retry_count >= v_max_retries;
    GET DIAGNOSTICS v_tmp = ROW_COUNT;
    org_failed := org_failed + v_tmp;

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

-- POST-CHECK: a função existe e roda (não deve lançar)
DO $$
DECLARE r jsonb;
BEGIN
  SELECT retry_stuck_executions() INTO r;
  IF r IS NULL OR NOT (r ? 'retried') THEN
    RAISE EXCEPTION 'Post-check FALHOU: retry_stuck_executions não retornou o shape esperado';
  END IF;
  RAISE NOTICE 'Fase 85 Onda 5 OK: retry_stuck_executions varre pending E running orfao (%).', r;
END $$;
