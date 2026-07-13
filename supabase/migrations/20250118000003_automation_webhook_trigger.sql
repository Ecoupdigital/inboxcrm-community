-- =====================================================
-- AUTOMAÇÃO: WEBHOOK INSTANTÂNEO COM PG_NET
-- =====================================================
-- Usa pg_net (nativo do Supabase) para chamar
-- automation-executor imediatamente quando mensagem chega
-- =====================================================

-- =====================================================
-- 1. HABILITAR EXTENSÃO PG_NET
-- =====================================================
CREATE EXTENSION IF NOT EXISTS pg_net;

-- =====================================================
-- 2. FUNÇÃO PARA CHAMAR AUTOMATION-EXECUTOR VIA HTTP
-- =====================================================
CREATE OR REPLACE FUNCTION call_automation_executor(
  p_automation_id UUID,
  p_execution_id UUID,
  p_trigger_data JSONB,
  p_context JSONB
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_request_id BIGINT;
  v_supabase_url TEXT;
  v_supabase_key TEXT;
BEGIN
  -- Pegar configurações (você precisa configurar estas variáveis)
  v_supabase_url := current_setting('app.supabase_url', true);
  v_supabase_key := current_setting('app.supabase_service_role_key', true);

  -- Se não estiver configurado, usar valor padrão e logar warning
  IF v_supabase_url IS NULL OR v_supabase_key IS NULL THEN
    RAISE WARNING 'Supabase URL ou Service Role Key não configurados. Configure com: ALTER DATABASE postgres SET app.supabase_url = ''https://xxx.supabase.co'';';
    RETURN NULL;
  END IF;

  -- Fazer request HTTP assíncrono
  SELECT net.http_post(
    url := v_supabase_url || '/functions/v1/automation-executor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_supabase_key
    ),
    body := jsonb_build_object(
      'automation_id', p_automation_id,
      'execution_id', p_execution_id,
      'trigger_data', p_trigger_data,
      'context', p_context
    )
  ) INTO v_request_id;

  RAISE NOTICE 'HTTP request % sent for execution %', v_request_id, p_execution_id;

  RETURN v_request_id;
END;
$$;

-- =====================================================
-- 3. ATUALIZAR FUNÇÃO TRIGGER_AUTOMATION
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation(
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
    -- Criar registro de execução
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

    -- Chamar automation-executor via HTTP
    BEGIN
      v_request_id := call_automation_executor(
        v_automation.id,
        v_execution_id,
        p_trigger_data,
        p_context
      );

      RAISE NOTICE 'HTTP request % queued for execution %', v_request_id, v_execution_id;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'Failed to call automation-executor: %. Execution will remain pending.', SQLERRM;
    END;

    -- Retornar IDs
    automation_id := v_automation.id;
    execution_id := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- =====================================================
-- 4. ATUALIZAR TRIGGER DE NOVA MENSAGEM
-- =====================================================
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

    -- Disparar automação
    PERFORM trigger_automation(
      'new_message',
      v_org_id,
      jsonb_build_object(
        'message_id', NEW.id,
        'body', NEW.body,
        'media_url', NEW.media_url,
        'conversation_id', NEW.conversation_id
      ),
      jsonb_build_object(
        'message', row_to_json(NEW)::jsonb,
        'contact', row_to_json(v_contact)::jsonb,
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
-- 5. COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION call_automation_executor IS
'Chama automation-executor Edge Function via pg_net para processar automação imediatamente';

COMMENT ON FUNCTION trigger_automation IS
'Dispara automação criando execução e chamando automation-executor via webhook HTTP';

-- =====================================================
-- INSTRUÇÕES FINAIS
-- =====================================================
-- Depois de rodar esta migration, configure as variáveis:
--
-- ALTER DATABASE postgres SET app.supabase_url = 'https://SEU-PROJETO.supabase.co';
-- ALTER DATABASE postgres SET app.supabase_service_role_key = 'SUA_SERVICE_ROLE_KEY';
--
-- Para pegar a Service Role Key:
-- Supabase Dashboard → Settings → API → service_role (secret)
-- =====================================================
