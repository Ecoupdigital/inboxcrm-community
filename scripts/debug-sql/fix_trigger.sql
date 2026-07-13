-- Corrigir função trigger_automation_on_new_message
-- Remove referência a NEW.channel_id que não existe na tabela messages_crmecoup
-- Busca channel_id através da tabela conversations_crmecoup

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

-- Recriar o trigger se necessário
DROP TRIGGER IF EXISTS on_new_message_trigger ON messages_crmecoup;

CREATE TRIGGER on_new_message_trigger
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_new_message();
