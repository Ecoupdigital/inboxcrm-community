-- =====================================================
-- Fase 27 Plano 07: ai_question — estado conversacional
--
-- Objetivo: suportar nó ai_question que pausa execução
-- aguardando resposta do contato no canal (WhatsApp/Instagram).
-- O webhook detecta paused execution awaiting answer e retoma
-- extraindo campos via IA. Caso o contato não responda dentro
-- do timeout configurado (1h–7d), o cron resume_paused_executions
-- retoma com handle 'timeout' (timeout_no_answer=true no
-- trigger_data).
--
-- Truths:
--  - automation_executions_crmecoup ganha colunas:
--      awaiting_answer_node_id (uuid → automation_nodes_crmecoup)
--      awaiting_contact_id     (uuid → contacts_crmecoup)
--  - Index parcial pra lookup rápido pelo webhook.
--  - resume_paused_executions atualizada (CREATE OR REPLACE):
--      detecta awaiting_answer_node_id IS NOT NULL e passa
--      timeout_no_answer:true no trigger_data, sinalizando ao
--      executor que deve seguir pelo handle 'timeout'.
-- =====================================================

-- 1. Colunas novas
ALTER TABLE automation_executions_crmecoup
  ADD COLUMN IF NOT EXISTS awaiting_answer_node_id uuid
    REFERENCES automation_nodes_crmecoup(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS awaiting_contact_id uuid
    REFERENCES contacts_crmecoup(id) ON DELETE CASCADE;

-- 2. Index parcial pra lookup pelo webhook
CREATE INDEX IF NOT EXISTS idx_executions_awaiting
  ON automation_executions_crmecoup(awaiting_contact_id, status)
  WHERE status = 'paused' AND awaiting_answer_node_id IS NOT NULL;

COMMENT ON COLUMN automation_executions_crmecoup.awaiting_answer_node_id IS
  'Quando NOT NULL e status=paused, indica que execução está pausada aguardando resposta do contato (nó ai_question).';

COMMENT ON COLUMN automation_executions_crmecoup.awaiting_contact_id IS
  'Contact que deve responder pra retomar execução pausada por ai_question. Webhook usa pra lookup.';

-- 3. Atualizar resume_paused_executions pra distinguir
--    wait_until_time (resume normal) de ai_question timeout
--    (timeout_no_answer:true).
CREATE OR REPLACE FUNCTION resume_paused_executions()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_exec RECORD;
  v_count int := 0;
  v_trigger_data jsonb;
  v_is_timeout boolean;
BEGIN
  FOR v_exec IN
    SELECT id, automation_id, current_node_id, context_snapshot,
           awaiting_answer_node_id, awaiting_contact_id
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
    -- Limpa awaiting flags ja que esta retomando (timeout sem
    -- resposta nesse caso).
    UPDATE automation_executions_crmecoup
    SET status = 'running',
        resume_at = NULL,
        awaiting_answer_node_id = NULL,
        awaiting_contact_id = NULL
    WHERE id = v_exec.id
      AND status = 'paused'; -- guard contra race

    IF NOT FOUND THEN
      -- Outro ciclo ja pegou esta execucao; pula.
      CONTINUE;
    END IF;

    -- Se a execucao estava aguardando resposta (ai_question) e
    -- chegou aqui, é porque o contato não respondeu no timeout.
    -- Sinaliza pro executor seguir pelo handle 'timeout'.
    v_is_timeout := v_exec.awaiting_answer_node_id IS NOT NULL;

    v_trigger_data := jsonb_build_object(
      'resume_from_node_id', v_exec.current_node_id,
      'resumed', true
    );

    IF v_is_timeout THEN
      v_trigger_data := v_trigger_data || jsonb_build_object(
        'timeout_no_answer', true,
        'awaiting_node_id', v_exec.awaiting_answer_node_id
      );
    END IF;

    -- Dispara executor com resume_from_node_id no trigger_data.
    -- trigger_data e jsonb livre; executor le a chave opcional.
    BEGIN
      PERFORM call_automation_executor_simple(
        v_exec.automation_id,
        v_exec.id,
        v_trigger_data,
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
'Chamada pelo pg_cron (1x/min) pra retomar execucoes em paused cujo resume_at ja passou. Marca status=running e limpa awaiting flags antes de disparar HTTP pra evitar double-fire. Se awaiting_answer_node_id estava setado, sinaliza timeout_no_answer:true no trigger_data pro executor seguir pelo handle timeout.';

-- =====================================================
-- Rollback (manual):
--
-- DROP INDEX IF EXISTS idx_executions_awaiting;
-- ALTER TABLE automation_executions_crmecoup
--   DROP COLUMN IF EXISTS awaiting_answer_node_id,
--   DROP COLUMN IF EXISTS awaiting_contact_id;
-- (Reaplicar versão da Fase 26-07 da função resume_paused_executions
--  caso necessário reverter.)
-- =====================================================
