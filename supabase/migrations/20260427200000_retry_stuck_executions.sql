-- Fase 28-06: stress test mostrou que ~4% das execuções em pico ficam pending stuck
-- por 503 transitório do Supabase Edge Runtime. call_automation_executor_simple
-- não tem retry. Esta migration agenda um cron que varre pending velhos e tenta
-- de novo até N tentativas.

ALTER TABLE automation_executions_crmecoup
  ADD COLUMN IF NOT EXISTS retry_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_retry_at timestamptz;

CREATE OR REPLACE FUNCTION retry_stuck_executions()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_exec RECORD;
  v_count int := 0;
  v_max_retries int := 5;
BEGIN
  -- pendings com >2min e <max retries — provavelmente vítimas de 503 transitório
  FOR v_exec IN
    SELECT id, automation_id, trigger_data, context_data, retry_count
    FROM automation_executions_crmecoup
    WHERE status = 'pending'
      AND started_at < now() - interval '2 minutes'
      AND retry_count < v_max_retries
    ORDER BY started_at
    LIMIT 50
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Marcar tentativa
    UPDATE automation_executions_crmecoup
    SET retry_count = retry_count + 1, last_retry_at = now()
    WHERE id = v_exec.id;

    -- Re-disparar via mesmo helper. Se cair em 503 de novo, próximo tick retenta.
    BEGIN
      PERFORM call_automation_executor_simple(
        v_exec.automation_id,
        v_exec.id,
        coalesce(v_exec.trigger_data, '{}'::jsonb),
        coalesce(v_exec.context_data, '{}'::jsonb)
      );
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '[retry_stuck_executions] retry failed for %: %', v_exec.id, SQLERRM;
    END;
  END LOOP;

  -- Marca pendings que esgotaram retries como failed (deixa rastro pra alerta)
  UPDATE automation_executions_crmecoup
  SET status = 'failed',
      error_message = coalesce(error_message, '') ||
        format('[retry_stuck_executions] gave up after %s retries', retry_count),
      completed_at = now()
  WHERE status = 'pending'
    AND started_at < now() - interval '15 minutes'
    AND retry_count >= v_max_retries;

  RETURN jsonb_build_object('retried', v_count, 'ts', now());
END $$;

-- Schedule: rodar a cada minuto
SELECT cron.unschedule('retry-stuck-executions') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'retry-stuck-executions'
);
SELECT cron.schedule('retry-stuck-executions', '* * * * *', 'SELECT retry_stuck_executions()');

COMMENT ON FUNCTION retry_stuck_executions() IS
  'Fase 28-06: re-dispara execuções pending stuck por 503 transitório. Max 5 tentativas com 2min de espaçamento. Após 15min vira failed.';
