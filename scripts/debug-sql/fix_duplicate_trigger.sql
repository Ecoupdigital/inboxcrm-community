-- =====================================================
-- FIX: Remover trigger duplicado causando mensagens duplas
-- =====================================================
-- PROBLEMA: Dois triggers diferentes executando a mesma função:
--   1. automation_trigger_new_message (das migrations)
--   2. on_new_message_trigger (do fix_trigger.sql)
--
-- SOLUÇÃO: Manter apenas um trigger (automation_trigger_new_message)
-- =====================================================

-- 1. Remover o trigger duplicado criado pelo fix_trigger.sql
DROP TRIGGER IF EXISTS on_new_message_trigger ON messages_crmecoup;

-- 2. Garantir que existe apenas o trigger principal
DROP TRIGGER IF EXISTS automation_trigger_new_message ON messages_crmecoup;

-- 3. Atualizar a função com a versão correta (que busca channel da conversation)
CREATE OR REPLACE FUNCTION trigger_automation_on_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_channel RECORD;
  v_conversation RECORD;
BEGIN
  -- Apenas processar mensagens recebidas (direção 'in')
  IF NEW.direction = 'in' THEN

    -- Buscar dados da conversa (que contém channel_id e contact_id)
    SELECT * INTO v_conversation
    FROM conversations_crmecoup
    WHERE id = NEW.conversation_id;

    -- Buscar dados do contato
    IF v_conversation.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact
      FROM contacts_crmecoup
      WHERE id = v_conversation.contact_id;
    END IF;

    -- Buscar dados do canal
    IF v_conversation.channel_id IS NOT NULL THEN
      SELECT * INTO v_channel
      FROM channels_crmecoup
      WHERE id = v_conversation.channel_id;
    END IF;

    -- Disparar automações com contexto completo
    PERFORM trigger_automation(
      'new_message',
      NEW.org_id,
      jsonb_build_object(
        'message_id', NEW.id,
        'body', NEW.body,
        'media_url', NEW.media_url,
        'timestamp', NEW.created_at
      ),
      jsonb_build_object(
        'message', row_to_json(NEW),
        'contact', row_to_json(v_contact),
        'channel', row_to_json(v_channel),
        'conversation', row_to_json(v_conversation)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Recriar apenas o trigger principal (nome padrão das migrations)
CREATE TRIGGER automation_trigger_new_message
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_new_message();

-- =====================================================
-- VALIDAÇÃO
-- =====================================================
-- Verificar que agora existe apenas 1 trigger:
SELECT
  trigger_name,
  event_manipulation,
  event_object_table,
  action_statement
FROM information_schema.triggers
WHERE event_object_table = 'messages_crmecoup'
  AND trigger_schema = 'public'
ORDER BY trigger_name;

-- Deve retornar APENAS 1 linha:
-- trigger_name: automation_trigger_new_message
-- event_manipulation: INSERT
-- event_object_table: messages_crmecoup
