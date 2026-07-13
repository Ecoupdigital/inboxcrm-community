-- Migration: Activity Triggers - Complete Activity Log
-- Description: Cria triggers para registrar TODAS as atividades do sistema
-- Date: 2025-01-08
-- Purpose: Log completo de: contatos, conversas, deals, campanhas, automações

-- =====================================================
-- 1. TRIGGER: Contato Criado
-- =====================================================

CREATE OR REPLACE FUNCTION log_contact_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'contact',
    jsonb_build_object(
      'title', 'Novo contato adicionado',
      'description', COALESCE(NEW.name, 'Contato sem nome') || ' foi adicionado aos contatos',
      'contact_name', NEW.name,
      'contact_id', NEW.id,
      'email', NEW.email,
      'phone', NEW.phone,
      'source', COALESCE(NEW.attributes_json->>'source', 'manual')
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contact_created_trigger ON contacts_crmecoup;

CREATE TRIGGER contact_created_trigger
  AFTER INSERT ON contacts_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_contact_created();

COMMENT ON FUNCTION log_contact_created IS 'Registra atividade quando um novo contato é criado';

-- =====================================================
-- 2. TRIGGER: Conversa Iniciada
-- =====================================================

CREATE OR REPLACE FUNCTION log_conversation_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact_name TEXT;
  v_channel_type TEXT;
BEGIN
  -- Buscar nome do contato
  SELECT name INTO v_contact_name
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  -- Buscar tipo do canal
  SELECT type INTO v_channel_type
  FROM channels_crmecoup
  WHERE id = NEW.channel_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'conversation',
    jsonb_build_object(
      'title', 'Nova conversa iniciada',
      'description', COALESCE(v_contact_name, 'Contato') || ' iniciou uma conversa via ' ||
                     CASE
                       WHEN v_channel_type = 'whatsapp' THEN 'WhatsApp'
                       WHEN v_channel_type = 'ig' THEN 'Instagram'
                       WHEN v_channel_type = 'email' THEN 'Email'
                       ELSE 'canal desconhecido'
                     END,
      'contact_name', v_contact_name,
      'contact_id', NEW.contact_id,
      'conversation_id', NEW.id,
      'channel_type', v_channel_type,
      'status', NEW.status
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conversation_created_trigger ON conversations_crmecoup;

CREATE TRIGGER conversation_created_trigger
  AFTER INSERT ON conversations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_conversation_created();

COMMENT ON FUNCTION log_conversation_created IS 'Registra atividade quando uma nova conversa é iniciada';

-- =====================================================
-- 3. TRIGGER: Deal Criado
-- =====================================================

CREATE OR REPLACE FUNCTION log_deal_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact_name TEXT;
  v_stage_name TEXT;
  v_pipeline_name TEXT;
BEGIN
  -- Buscar informações relacionadas
  SELECT name INTO v_contact_name
  FROM contacts_crmecoup
  WHERE id = NEW.contact_id;

  SELECT name INTO v_stage_name
  FROM stages_crmecoup
  WHERE id = NEW.stage_id;

  SELECT name INTO v_pipeline_name
  FROM pipelines_crmecoup
  WHERE id = NEW.pipeline_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'deal',
    jsonb_build_object(
      'title', 'Deal "' || NEW.title || '" criado',
      'description', COALESCE(v_contact_name, 'Contato') || ' • ' ||
                     COALESCE(v_stage_name, 'Stage') || ' • ' ||
                     COALESCE(v_pipeline_name, 'Pipeline'),
      'contact_name', v_contact_name,
      'contact_id', NEW.contact_id,
      'deal_id', NEW.id,
      'deal_title', NEW.title,
      'deal_value', NEW.value,
      'stage_name', v_stage_name,
      'pipeline_name', v_pipeline_name,
      'action', 'created'
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deal_created_trigger ON deals_crmecoup;

CREATE TRIGGER deal_created_trigger
  AFTER INSERT ON deals_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_deal_created();

COMMENT ON FUNCTION log_deal_created IS 'Registra atividade quando um novo deal é criado';

-- =====================================================
-- 4. TRIGGER: Deal Movido (Stage Changed)
-- =====================================================

CREATE OR REPLACE FUNCTION log_deal_moved()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact_name TEXT;
  v_old_stage_name TEXT;
  v_new_stage_name TEXT;
  v_pipeline_name TEXT;
BEGIN
  -- Só registra se o stage mudou
  IF OLD.stage_id IS DISTINCT FROM NEW.stage_id THEN
    -- Buscar informações relacionadas
    SELECT name INTO v_contact_name
    FROM contacts_crmecoup
    WHERE id = NEW.contact_id;

    SELECT name INTO v_old_stage_name
    FROM stages_crmecoup
    WHERE id = OLD.stage_id;

    SELECT name INTO v_new_stage_name
    FROM stages_crmecoup
    WHERE id = NEW.stage_id;

    SELECT name INTO v_pipeline_name
    FROM pipelines_crmecoup
    WHERE id = NEW.pipeline_id;

    INSERT INTO activities_crmecoup (org_id, type, payload_json)
    VALUES (
      NEW.org_id,
      'deal',
      jsonb_build_object(
        'title', 'Deal "' || NEW.title || '" movido',
        'description', 'De "' || COALESCE(v_old_stage_name, 'Stage anterior') ||
                       '" para "' || COALESCE(v_new_stage_name, 'Novo stage') || '"',
        'contact_name', v_contact_name,
        'contact_id', NEW.contact_id,
        'deal_id', NEW.id,
        'deal_title', NEW.title,
        'deal_value', NEW.value,
        'old_stage_name', v_old_stage_name,
        'new_stage_name', v_new_stage_name,
        'pipeline_name', v_pipeline_name,
        'action', 'moved'
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS deal_moved_trigger ON deals_crmecoup;

CREATE TRIGGER deal_moved_trigger
  AFTER UPDATE ON deals_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_deal_moved();

COMMENT ON FUNCTION log_deal_moved IS 'Registra atividade quando um deal é movido entre stages';

-- =====================================================
-- 5. TRIGGER: Campanha Criada
-- =====================================================

CREATE OR REPLACE FUNCTION log_campaign_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_channel_name TEXT;
BEGIN
  -- Buscar nome do canal
  SELECT name INTO v_channel_name
  FROM channels_crmecoup
  WHERE id = NEW.channel_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'campaign',
    jsonb_build_object(
      'title', 'Campanha "' || NEW.name || '" criada',
      'description', 'Nova campanha criada no canal ' || COALESCE(v_channel_name, 'desconhecido'),
      'campaign_id', NEW.id,
      'campaign_name', NEW.name,
      'channel_name', v_channel_name,
      'status', NEW.status,
      'scheduled_at', NEW.scheduled_at
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS campaign_created_trigger ON campaigns_crmecoup;

CREATE TRIGGER campaign_created_trigger
  AFTER INSERT ON campaigns_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_campaign_created();

COMMENT ON FUNCTION log_campaign_created IS 'Registra atividade quando uma nova campanha é criada';

-- =====================================================
-- 6. TRIGGER: Automação Criada
-- =====================================================

CREATE OR REPLACE FUNCTION log_automation_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    NEW.org_id,
    'automation',
    jsonb_build_object(
      'title', 'Automação "' || NEW.name || '" criada',
      'description', 'Nova automação criada' ||
                     CASE
                       WHEN NEW.is_active THEN ' e ativada'
                       ELSE ' (inativa)'
                     END,
      'automation_id', NEW.id,
      'automation_name', NEW.name,
      'trigger_type', NEW.trigger_type,
      'is_active', NEW.is_active
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS automation_created_trigger ON automations_crmecoup;

CREATE TRIGGER automation_created_trigger
  AFTER INSERT ON automations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_automation_created();

COMMENT ON FUNCTION log_automation_created IS 'Registra atividade quando uma nova automação é criada';

-- =====================================================
-- 7. TRIGGER: Automação Ativada/Desativada
-- =====================================================

CREATE OR REPLACE FUNCTION log_automation_toggled()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Só registra se o status mudou
  IF OLD.is_active IS DISTINCT FROM NEW.is_active THEN
    INSERT INTO activities_crmecoup (org_id, type, payload_json)
    VALUES (
      NEW.org_id,
      'automation',
      jsonb_build_object(
        'title', 'Automação "' || NEW.name || '" ' ||
                 CASE
                   WHEN NEW.is_active THEN 'ativada'
                   ELSE 'desativada'
                 END,
        'description', 'Status da automação alterado para ' ||
                       CASE
                         WHEN NEW.is_active THEN 'ativo'
                         ELSE 'inativo'
                       END,
        'automation_id', NEW.id,
        'automation_name', NEW.name,
        'trigger_type', NEW.trigger_type,
        'is_active', NEW.is_active,
        'action', 'toggled'
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS automation_toggled_trigger ON automations_crmecoup;

CREATE TRIGGER automation_toggled_trigger
  AFTER UPDATE ON automations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_automation_toggled();

COMMENT ON FUNCTION log_automation_toggled IS 'Registra atividade quando uma automação é ativada ou desativada';

-- =====================================================
-- 8. TRIGGER: Mensagem Enviada/Recebida (OPCIONAL)
-- =====================================================
-- DESCOMENTADO: Este trigger gera MUITO volume de atividades
-- Recomendado apenas se você realmente precisa de log de mensagens individuais

/*
CREATE OR REPLACE FUNCTION log_message_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact_name TEXT;
  v_conversation_id UUID;
  v_org_id UUID;
BEGIN
  -- Buscar conversa e org_id
  SELECT contact_id, org_id INTO v_conversation_id, v_org_id
  FROM conversations_crmecoup
  WHERE id = NEW.conversation_id;

  -- Buscar nome do contato
  SELECT name INTO v_contact_name
  FROM contacts_crmecoup c
  INNER JOIN conversations_crmecoup conv ON c.id = conv.contact_id
  WHERE conv.id = NEW.conversation_id;

  INSERT INTO activities_crmecoup (org_id, type, payload_json)
  VALUES (
    v_org_id,
    'message',
    jsonb_build_object(
      'title', CASE
                 WHEN NEW.direction = 'in' THEN 'Mensagem recebida'
                 ELSE 'Mensagem enviada'
               END,
      'description', COALESCE(v_contact_name, 'Contato') || ' • ' ||
                     CASE
                       WHEN NEW.direction = 'in' THEN 'recebeu'
                       ELSE 'enviou'
                     END || ' mensagem',
      'contact_name', v_contact_name,
      'message_id', NEW.id,
      'conversation_id', NEW.conversation_id,
      'direction', NEW.direction,
      'message_preview', LEFT(NEW.body, 100)
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS message_created_trigger ON messages_crmecoup;

CREATE TRIGGER message_created_trigger
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION log_message_created();

COMMENT ON FUNCTION log_message_created IS 'Registra atividade quando uma mensagem é enviada ou recebida (GERA MUITO VOLUME)';
*/

-- =====================================================
-- RESUMO DOS TRIGGERS CRIADOS
-- =====================================================

-- SELECT
--   trigger_name,
--   event_manipulation,
--   event_object_table,
--   action_statement
-- FROM information_schema.triggers
-- WHERE trigger_schema = 'public'
-- AND trigger_name LIKE '%activity%' OR trigger_name LIKE '%_created_trigger' OR trigger_name LIKE '%_moved_trigger' OR trigger_name LIKE '%_toggled_trigger'
-- ORDER BY event_object_table, trigger_name;

-- Para verificar os triggers criados, execute:
-- SELECT * FROM pg_trigger WHERE tgname LIKE '%created_trigger%' OR tgname LIKE '%moved_trigger%' OR tgname LIKE '%toggled_trigger%';
