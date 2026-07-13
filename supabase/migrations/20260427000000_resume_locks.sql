-- =====================================================
-- Fase 28 Plano 01: Race conditions e locks
--
-- Objetivo: evitar double-fire em resume_paused_executions
-- quando duas invocações concorrem (cron + manual, ou re-entrada
-- do cron antes do ciclo anterior terminar).
--
-- Mudança: SELECT principal ganha FOR UPDATE SKIP LOCKED, então
-- cada execução em paused fica travada na transação que a leu —
-- a invocação concorrente simplesmente pula. O guard
-- "AND status = 'paused'" no UPDATE permanece como defesa
-- adicional (belt-and-suspenders).
--
-- Resto da lógica (timeout vs resume normal, dispatch via
-- call_automation_executor_simple, fallback de status='failed'
-- em exceção, limpeza de awaiting flags) é mantido idêntico
-- à versão da Fase 27-07.
--
-- Truths:
--  - resume_paused_executions usa SELECT FOR UPDATE SKIP LOCKED
--    pra evitar double-fire entre cron e manual.
--  - Webhook resume verifica status='paused' atomicamente antes
--    de invocar executor (mudança no edge function, não SQL).
--  - Cron + webhook concorrentes não causam double-execution.
-- =====================================================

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
    FOR UPDATE SKIP LOCKED  -- pega só o que ninguém mais segura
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
'Chamada pelo pg_cron (1x/min) pra retomar execucoes em paused cujo resume_at ja passou. SELECT principal usa FOR UPDATE SKIP LOCKED pra evitar double-fire entre invocacoes concorrentes (Fase 28-01). Marca status=running e limpa awaiting flags antes de disparar HTTP. Se awaiting_answer_node_id estava setado, sinaliza timeout_no_answer:true no trigger_data pro executor seguir pelo handle timeout.';

-- =====================================================
-- Rollback (manual): reaplicar versão da Fase 27-07
-- (migration 20260426300000_ai_question_state.sql) que tem a
-- mesma função sem FOR UPDATE SKIP LOCKED.
-- =====================================================
