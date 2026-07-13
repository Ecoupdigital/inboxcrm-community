-- =====================================================
-- SISTEMA DE TRIGGERS AUTOMÁTICOS PARA AUTOMAÇÕES
-- =====================================================

-- =====================================================
-- 1. FUNÇÃO PARA INCREMENTAR ESTATÍSTICAS
-- =====================================================
CREATE OR REPLACE FUNCTION increment_automation_stats(
  p_automation_id UUID,
  p_success BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE automations_crmecoup
  SET
    execution_count = execution_count + 1,
    success_count = CASE WHEN p_success THEN success_count + 1 ELSE success_count END,
    failure_count = CASE WHEN NOT p_success THEN failure_count + 1 ELSE failure_count END,
    last_run_at = NOW()
  WHERE id = p_automation_id;
END;
$$;

-- =====================================================
-- 2. FUNÇÃO PARA DISPARAR AUTOMAÇÃO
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
BEGIN
  -- Buscar automações ativas com o trigger type
  FOR v_automation IN
    SELECT id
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

    -- Notificar via pg_notify para worker processar
    PERFORM pg_notify(
      'automation_queue',
      json_build_object(
        'automation_id', v_automation.id,
        'execution_id', v_execution_id,
        'trigger_type', p_trigger_type,
        'org_id', p_org_id
      )::text
    );

    -- Retornar IDs
    automation_id := v_automation.id;
    execution_id := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$$;

-- =====================================================
-- 3. TRIGGER: NOVA MENSAGEM
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation_on_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_channel RECORD;
BEGIN
  -- Apenas mensagens recebidas (direction = 'in')
  IF NEW.direction = 'in' THEN
    -- Buscar dados do contato
    SELECT * INTO v_contact
    FROM contacts_crmecoup
    WHERE id = NEW.contact_id;

    -- Buscar dados do canal
    SELECT * INTO v_channel
    FROM channels_crmecoup
    WHERE id = NEW.channel_id;

    -- Disparar automações
    PERFORM trigger_automation(
      'new_message',
      NEW.org_id,
      jsonb_build_object(
        'message_id', NEW.id,
        'body', NEW.body,
        'media_url', NEW.media_url,
        'media_type', NEW.media_type,
        'timestamp', NEW.created_at
      ),
      jsonb_build_object(
        'message', row_to_json(NEW),
        'contact', row_to_json(v_contact),
        'channel', row_to_json(v_channel)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Criar trigger na tabela de mensagens
DROP TRIGGER IF EXISTS automation_trigger_new_message ON messages_crmecoup;
CREATE TRIGGER automation_trigger_new_message
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_new_message();

-- =====================================================
-- 4. TRIGGER: MUDANÇA DE STAGE (DEAL)
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation_on_deal_stage_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
BEGIN
  -- Apenas se o stage mudou
  IF OLD.stage IS DISTINCT FROM NEW.stage THEN
    -- Buscar contato se existir
    IF NEW.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact
      FROM contacts_crmecoup
      WHERE id = NEW.contact_id;
    END IF;

    -- Disparar automações
    PERFORM trigger_automation(
      'deal_stage_change',
      NEW.org_id,
      jsonb_build_object(
        'deal_id', NEW.id,
        'old_stage', OLD.stage,
        'new_stage', NEW.stage,
        'timestamp', NOW()
      ),
      jsonb_build_object(
        'deal', row_to_json(NEW),
        'contact', row_to_json(v_contact)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Criar trigger na tabela de deals
DROP TRIGGER IF EXISTS automation_trigger_deal_stage_change ON deals_crmecoup;
CREATE TRIGGER automation_trigger_deal_stage_change
  AFTER UPDATE ON deals_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_deal_stage_change();

-- =====================================================
-- 5. TRIGGER: NOVO CONTATO
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation_on_new_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Disparar automações
  PERFORM trigger_automation(
    'new_contact',
    NEW.org_id,
    jsonb_build_object(
      'contact_id', NEW.id,
      'name', NEW.name,
      'phone', NEW.phone,
      'email', NEW.email,
      'timestamp', NEW.created_at
    ),
    jsonb_build_object(
      'contact', row_to_json(NEW)
    )
  );

  RETURN NEW;
END;
$$;

-- Criar trigger na tabela de contatos
DROP TRIGGER IF EXISTS automation_trigger_new_contact ON contacts_crmecoup;
CREATE TRIGGER automation_trigger_new_contact
  AFTER INSERT ON contacts_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_new_contact();

-- =====================================================
-- 6. TRIGGER: TAG ADICIONADA
-- =====================================================
-- Nota: Assumindo que existe uma tabela de tags (ajuste conforme seu schema)
CREATE OR REPLACE FUNCTION trigger_automation_on_tag_added()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_org_id UUID;
  v_contact RECORD;
BEGIN
  -- Determinar org_id baseado na entidade tagueada
  IF NEW.entity_type = 'contact' THEN
    -- Buscar contato e org_id
    SELECT * INTO v_contact
    FROM contacts_crmecoup
    WHERE id = NEW.entity_id;

    v_org_id := v_contact.org_id;

    -- Disparar automações
    PERFORM trigger_automation(
      'tag_added',
      v_org_id,
      jsonb_build_object(
        'tag_id', NEW.id,
        'tag_name', NEW.tag_name,
        'entity_type', NEW.entity_type,
        'entity_id', NEW.entity_id,
        'timestamp', NEW.created_at
      ),
      jsonb_build_object(
        'tag', row_to_json(NEW),
        'contact', row_to_json(v_contact)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Comentário: Descomentar quando tabela de tags existir
-- DROP TRIGGER IF EXISTS automation_trigger_tag_added ON tags_crmecoup;
-- CREATE TRIGGER automation_trigger_tag_added
--   AFTER INSERT ON tags_crmecoup
--   FOR EACH ROW
--   EXECUTE FUNCTION trigger_automation_on_tag_added();

-- =====================================================
-- 7. FUNÇÃO PARA WEBHOOK TRIGGER
-- =====================================================
-- Esta função pode ser chamada de uma Edge Function
CREATE OR REPLACE FUNCTION trigger_automation_webhook(
  p_webhook_id UUID,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_automation RECORD;
  v_result JSONB;
BEGIN
  -- Buscar automações com webhook específico
  SELECT * INTO v_automation
  FROM automations_crmecoup
  WHERE trigger_type = 'webhook'
    AND is_active = true
    AND trigger_config->>'webhook_id' = p_webhook_id::text
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'No active automation found for this webhook'
    );
  END IF;

  -- Disparar automação
  PERFORM trigger_automation(
    'webhook',
    v_automation.org_id,
    jsonb_build_object(
      'webhook_id', p_webhook_id,
      'payload', p_payload,
      'timestamp', NOW()
    ),
    jsonb_build_object(
      'webhook_payload', p_payload
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'automation_id', v_automation.id
  );
END;
$$;

-- =====================================================
-- 8. FUNÇÕES HELPER PARA SCHEDULED TRIGGERS
-- =====================================================
-- Estas serão chamadas por um cron job externo (ex: pg_cron ou worker)

CREATE OR REPLACE FUNCTION process_scheduled_automations()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_automation RECORD;
  v_count INTEGER := 0;
BEGIN
  -- Buscar automações agendadas ativas
  FOR v_automation IN
    SELECT *
    FROM automations_crmecoup
    WHERE trigger_type = 'scheduled'
      AND is_active = true
      -- Adicionar lógica de cron expression aqui
  LOOP
    -- Disparar automação
    PERFORM trigger_automation(
      'scheduled',
      v_automation.org_id,
      jsonb_build_object(
        'automation_id', v_automation.id,
        'scheduled_time', NOW(),
        'cron_expression', v_automation.trigger_config->>'cron_expression'
      ),
      '{}'::JSONB
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'automations_triggered', v_count
  );
END;
$$;

-- =====================================================
-- 9. ÍNDICES ADICIONAIS PARA PERFORMANCE
-- =====================================================
CREATE INDEX IF NOT EXISTS idx_automations_trigger_type_active
  ON automations_crmecoup(trigger_type, is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_automations_trigger_config_webhook
  ON automations_crmecoup USING gin(trigger_config)
  WHERE trigger_type = 'webhook';

-- =====================================================
-- 10. COMENTÁRIOS
-- =====================================================
COMMENT ON FUNCTION trigger_automation IS 'Dispara automações baseadas em um tipo de trigger';
COMMENT ON FUNCTION trigger_automation_on_new_message IS 'Trigger automático quando nova mensagem é recebida';
COMMENT ON FUNCTION trigger_automation_on_deal_stage_change IS 'Trigger automático quando deal muda de estágio';
COMMENT ON FUNCTION trigger_automation_on_new_contact IS 'Trigger automático quando novo contato é criado';
COMMENT ON FUNCTION trigger_automation_webhook IS 'Dispara automação via webhook externo';
COMMENT ON FUNCTION process_scheduled_automations IS 'Processa automações agendadas (cron)';
