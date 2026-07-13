-- =====================================================
-- AUTOMAÇÃO: EXECUÇÃO DIRETA SEM WORKER
-- =====================================================
-- Esta migration modifica o sistema para chamar
-- automation-executor DIRETAMENTE via http request
-- em vez de depender do automation-worker
-- =====================================================

-- =====================================================
-- 1. FUNÇÃO PARA CHAMAR EDGE FUNCTION VIA HTTP
-- =====================================================
CREATE OR REPLACE FUNCTION invoke_edge_function(
  function_name TEXT,
  payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_result JSONB;
  v_supabase_url TEXT;
  v_supabase_anon_key TEXT;
BEGIN
  -- Pegar URL do Supabase das env vars (você vai configurar via Dashboard)
  -- Por enquanto, vamos apenas logar e criar a execução
  -- A execução real será feita via webhook ou worker externo

  RAISE NOTICE 'Edge function call: % with payload: %', function_name, payload;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Execution queued'
  );
END;
$$;

-- =====================================================
-- 2. NOVA FUNÇÃO TRIGGER_AUTOMATION COM EXECUÇÃO DIRETA
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation_direct(
  p_trigger_type TEXT,
  p_org_id UUID,
  p_trigger_data JSONB,
  p_context JSONB DEFAULT '{}'::JSONB
)
RETURNS TABLE(automation_id UUID, execution_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_automation RECORD;
  v_execution_id UUID;
  v_supabase_url TEXT;
  v_request_id BIGINT;
BEGIN
  -- Buscar automações ativas com o trigger type
  FOR v_automation IN
    SELECT id, name
    FROM automations_crmecoup
    WHERE org_id = p_org_id
      AND trigger_type = p_trigger_type
      AND is_active = true
  LOOP
    -- Criar registro de execução COM STATUS PENDING
    INSERT INTO automation_executions_crmecoup (
      automation_id,
      org_id,
      trigger_data,
      context_data,
      status
    ) VALUES (
      v_automation.id,
      p_org_id,
      p_trigger_data,
      p_context,
      'pending'
    )
    RETURNING id INTO v_execution_id;

    RAISE NOTICE 'Created execution % for automation % (%)',
      v_execution_id, v_automation.id, v_automation.name;

    -- Fazer HTTP request para automation-executor Edge Function
    -- Usando pg_net extension (se disponível) ou http extension
    BEGIN
      -- Tentar usar http extension
      SELECT content::jsonb INTO v_supabase_url
      FROM http((
        'POST',
        current_setting('app.settings.supabase_url', true) || '/functions/v1/automation-executor',
        ARRAY[
          http_header('Authorization', 'Bearer ' || current_setting('app.settings.supabase_anon_key', true)),
          http_header('Content-Type', 'application/json')
        ],
        'application/json',
        jsonb_build_object(
          'automation_id', v_automation.id,
          'trigger_data', p_trigger_data,
          'context', p_context
        )::text
      ));

      RAISE NOTICE 'HTTP request sent for execution %', v_execution_id;
    EXCEPTION
      WHEN OTHERS THEN
        -- Se http extension não estiver disponível, apenas logar
        RAISE WARNING 'Could not send HTTP request: %. Execution will remain pending.', SQLERRM;

        -- Usar pg_notify como fallback
        PERFORM pg_notify(
          'automation_queue',
          json_build_object(
            'automation_id', v_automation.id,
            'execution_id', v_execution_id,
            'trigger_type', p_trigger_type,
            'org_id', p_org_id
          )::text
        );
    END;

    -- Retornar IDs
    automation_id := v_automation.id;
    execution_id := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- =====================================================
-- 3. ATUALIZAR TRIGGERS PARA USAR NOVA FUNÇÃO
-- =====================================================

-- Trigger: Nova Mensagem
CREATE OR REPLACE FUNCTION trigger_automation_on_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_channel RECORD;
  v_org_id UUID;
BEGIN
  -- Apenas mensagens recebidas (direction = 'in')
  IF NEW.direction = 'in' THEN
    -- Buscar conversation para pegar contact e org_id
    SELECT c.*, conv.org_id
    INTO v_contact
    FROM conversations_crmecoup conv
    INNER JOIN contacts_crmecoup c ON c.id = conv.contact_id
    WHERE conv.id = NEW.conversation_id;

    v_org_id := v_contact.org_id;

    -- Buscar channel
    SELECT ch.*
    INTO v_channel
    FROM conversations_crmecoup conv
    INNER JOIN channels_crmecoup ch ON ch.id = conv.channel_id
    WHERE conv.id = NEW.conversation_id;

    -- Disparar automação usando função direta
    PERFORM trigger_automation_direct(
      'new_message',
      v_org_id,
      jsonb_build_object(
        'message_id', NEW.id,
        'body', NEW.body,
        'media_url', NEW.media_url,
        'conversation_id', NEW.conversation_id
      ),
      jsonb_build_object(
        'message', row_to_json(NEW),
        'contact', row_to_json(v_contact),
        'channel_id', v_channel.id,
        'channel_type', v_channel.type
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Recriar o trigger
DROP TRIGGER IF EXISTS automation_trigger_new_message ON messages_crmecoup;
CREATE TRIGGER automation_trigger_new_message
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_new_message();

-- =====================================================
-- 4. FUNÇÃO PARA PROCESSAR FILA MANUALMENTE
-- =====================================================
-- Esta função pode ser chamada por um cron job ou webhook
CREATE OR REPLACE FUNCTION process_automation_queue()
RETURNS TABLE(
  execution_id UUID,
  automation_id UUID,
  status TEXT,
  error TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_execution RECORD;
  v_result JSONB;
BEGIN
  -- Buscar execuções pendentes (criadas há mais de 5 segundos)
  FOR v_execution IN
    SELECT
      ae.id as execution_id,
      ae.automation_id,
      ae.trigger_data,
      ae.context_data
    FROM automation_executions_crmecoup ae
    WHERE ae.status = 'pending'
      AND ae.started_at < NOW() - INTERVAL '5 seconds'
    ORDER BY ae.started_at
    LIMIT 10
  LOOP
    BEGIN
      -- Atualizar status para running
      UPDATE automation_executions_crmecoup
      SET status = 'running'
      WHERE id = v_execution.execution_id;

      -- Aqui você chamaria a Edge Function
      -- Por enquanto, apenas marcar como failed com mensagem
      UPDATE automation_executions_crmecoup
      SET
        status = 'failed',
        error_message = 'Awaiting worker deployment - use manual trigger or deploy automation-worker',
        completed_at = NOW()
      WHERE id = v_execution.execution_id;

      execution_id := v_execution.execution_id;
      automation_id := v_execution.automation_id;
      status := 'failed';
      error := 'Worker not deployed';
      RETURN NEXT;

    EXCEPTION
      WHEN OTHERS THEN
        -- Marcar como failed
        UPDATE automation_executions_crmecoup
        SET
          status = 'failed',
          error_message = SQLERRM,
          completed_at = NOW()
        WHERE id = v_execution.execution_id;

        execution_id := v_execution.execution_id;
        automation_id := v_execution.automation_id;
        status := 'failed';
        error := SQLERRM;
        RETURN NEXT;
    END;
  END LOOP;
END;
$$;

-- =====================================================
-- 5. COMENTÁRIOS E INSTRUÇÕES
-- =====================================================
COMMENT ON FUNCTION trigger_automation_direct IS
'Dispara automação e tenta chamar automation-executor diretamente via HTTP. Requer extensão http ou pg_net.';

COMMENT ON FUNCTION process_automation_queue IS
'Processa fila de execuções pendentes. Chame via cron job ou webhook periódico.';

-- =====================================================
-- INSTRUÇÕES DE USO
-- =====================================================
-- Para habilitar HTTP requests do PostgreSQL, você precisa:
--
-- 1. Habilitar extensão http no Supabase:
--    - Vá em Database → Extensions
--    - Habilite "http" ou "pg_net"
--
-- 2. Configurar variáveis de ambiente no PostgreSQL:
--    ALTER DATABASE postgres SET app.settings.supabase_url = 'https://seu-projeto.supabase.co';
--    ALTER DATABASE postgres SET app.settings.supabase_anon_key = 'sua-anon-key';
--
-- 3. OU deployar automation-worker Edge Function
--
-- 4. OU criar um cron job que chama process_automation_queue() periodicamente
-- =====================================================
