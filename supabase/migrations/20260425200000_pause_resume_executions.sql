-- =====================================================
-- Fase 26 Plano 07: wait_until_time real via pause/resume
--
-- Objetivo: substituir stub de wait_until_time por pause real.
-- Executor grava status='paused' + resume_at + current_node_id +
-- context_snapshot. Job pg_cron (1x/min) busca paused cujo resume_at
-- ja passou e invoca call_automation_executor_simple com
-- trigger_data = {resume_from_node_id: <node>}, permitindo o
-- executor retomar a partir do no seguinte.
--
-- Truths:
--  - automation_executions_crmecoup ganha colunas: paused_at,
--    resume_at, current_node_id, context_snapshot.
--  - status check constraint aceita 'paused'.
--  - Index parcial idx_executions_paused_resume pra scan rapido
--    pelo cron.
--  - Function resume_paused_executions() retoma ate 50/ciclo.
--  - Cron job 'resume-paused-executions' roda a cada minuto.
-- =====================================================

-- 1. Colunas novas
ALTER TABLE automation_executions_crmecoup
  ADD COLUMN IF NOT EXISTS paused_at      timestamptz,
  ADD COLUMN IF NOT EXISTS resume_at      timestamptz,
  ADD COLUMN IF NOT EXISTS current_node_id uuid REFERENCES automation_nodes_crmecoup(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS context_snapshot jsonb;

-- 2. Status constraint aceitando 'paused'
ALTER TABLE automation_executions_crmecoup
  DROP CONSTRAINT IF EXISTS automation_executions_status_check;

ALTER TABLE automation_executions_crmecoup
  ADD CONSTRAINT automation_executions_status_check
  CHECK (status IN ('pending', 'running', 'paused', 'completed', 'failed'));

-- 3. Index parcial pra scan do cron
CREATE INDEX IF NOT EXISTS idx_executions_paused_resume
  ON automation_executions_crmecoup(resume_at)
  WHERE status = 'paused';

-- 4. Function resume_paused_executions — chamada pelo cron
CREATE OR REPLACE FUNCTION resume_paused_executions()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_exec RECORD;
  v_count int := 0;
BEGIN
  FOR v_exec IN
    SELECT id, automation_id, current_node_id, context_snapshot
    FROM automation_executions_crmecoup
    WHERE status = 'paused'
      AND resume_at IS NOT NULL
      AND resume_at <= now()
      AND current_node_id IS NOT NULL
    ORDER BY resume_at ASC
    LIMIT 50
  LOOP
    -- Marcar como running ANTES de disparar, pra evitar double-fire
    -- se o cron reentrar enquanto o executor ainda nao respondeu.
    UPDATE automation_executions_crmecoup
    SET status = 'running',
        resume_at = NULL
    WHERE id = v_exec.id
      AND status = 'paused'; -- guard contra race

    IF NOT FOUND THEN
      -- Outro ciclo ja pegou esta execucao; pula.
      CONTINUE;
    END IF;

    -- Dispara executor com resume_from_node_id no trigger_data.
    -- trigger_data e jsonb livre; executor le a chave opcional.
    BEGIN
      PERFORM call_automation_executor_simple(
        v_exec.automation_id,
        v_exec.id,
        jsonb_build_object(
          'resume_from_node_id', v_exec.current_node_id,
          'resumed', true
        ),
        COALESCE(v_exec.context_snapshot, '{}'::jsonb)
      );
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      -- Se falhar em disparar o HTTP, marca execucao como failed
      -- pra nao deixar orfa em 'running' pra sempre.
      UPDATE automation_executions_crmecoup
      SET status = 'failed',
          error_message = 'resume_paused_executions failed: ' || SQLERRM,
          completed_at = now()
      WHERE id = v_exec.id;
      RAISE WARNING 'resume_paused_executions: failed to resume % (%)',
        v_exec.id, SQLERRM;
    END;
  END LOOP;

  RETURN jsonb_build_object('resumed', v_count, 'ts', now());
END;
$$;

COMMENT ON FUNCTION resume_paused_executions IS
'Chamada pelo pg_cron (1x/min) pra retomar execucoes em paused cujo resume_at ja passou. Marca status=running antes de disparar HTTP pra evitar double-fire.';

-- 5. Agendar job pg_cron (1x por minuto)
-- Idempotente: remove job existente antes de recriar.
SELECT cron.unschedule('resume-paused-executions')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'resume-paused-executions');

SELECT cron.schedule(
  'resume-paused-executions',
  '* * * * *',
  'SELECT resume_paused_executions()'
);

-- =====================================================
-- Rollback (manual):
--
-- SELECT cron.unschedule('resume-paused-executions');
-- DROP FUNCTION IF EXISTS resume_paused_executions();
-- DROP INDEX IF EXISTS idx_executions_paused_resume;
-- ALTER TABLE automation_executions_crmecoup
--   DROP CONSTRAINT IF EXISTS automation_executions_status_check;
-- ALTER TABLE automation_executions_crmecoup
--   ADD CONSTRAINT automation_executions_status_check
--   CHECK (status IN ('pending', 'running', 'completed', 'failed'));
-- ALTER TABLE automation_executions_crmecoup
--   DROP COLUMN IF EXISTS paused_at,
--   DROP COLUMN IF EXISTS resume_at,
--   DROP COLUMN IF EXISTS current_node_id,
--   DROP COLUMN IF EXISTS context_snapshot;
-- =====================================================
