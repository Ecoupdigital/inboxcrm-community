-- Fase 68 pendência pré-merge: guard channel_id IS NULL no trigger de automação
-- Bug: trigger_automation_on_new_message acessa v_channel.type sem verificar se o
-- record foi atribuído. Quando conversa.channel_id IS NULL (conversas órfãs criadas
-- após SET NULL da fase 61), PL/pgSQL lança 55000 "record not assigned yet".
--
-- Fix: quando channel_id IS NULL, pular o dispatch de automação gracefully.
-- Comportamento decidido: conversas órfãs (sem canal) não disparam automações de
-- new_message, pois não é possível determinar channel_type para filtros.
-- Isso é seguro: conversas órfãs não recebem mensagens reais (channel desconectado).

CREATE OR REPLACE FUNCTION public.trigger_automation_on_new_message()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
AS $function$
DECLARE
  v_contact      RECORD;
  v_channel      RECORD;
  v_conversation RECORD;
BEGIN
  -- Aceitar apenas direcoes validas (in/out).
  IF NEW.direction NOT IN ('in', 'out') THEN
    RETURN NEW;
  END IF;

  -- Notas internas nunca disparam automacoes.
  IF COALESCE(NEW.private, false) THEN
    RETURN NEW;
  END IF;

  -- ONDA3 anti-loop: mensagem enviada por automacao ou campanha nunca re-dispara.
  -- automation_sent gravado pelo executor (Fase 64-01); campaign_id por campanhas.
  IF NEW.direction = 'out'
     AND (
       COALESCE(NEW.metadata_json->>'automation_sent', '') = 'true'
       OR NEW.campaign_id IS NOT NULL
     )
  THEN
    RETURN NEW;
  END IF;

  -- Buscar dados da conversa (channel_id e contact_id).
  SELECT * INTO v_conversation
  FROM conversations_crmecoup
  WHERE id = NEW.conversation_id;

  -- Guard: conversa orfã (channel_id IS NULL) — pular dispatch gracefully.
  -- Conversas ficam orphas quando o canal é deletado (SET NULL, fase 61).
  -- Sem channel_id não é possível resolver channel_type para filtros de automação.
  IF v_conversation.channel_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Buscar contato.
  IF v_conversation.contact_id IS NOT NULL THEN
    SELECT * INTO v_contact
    FROM contacts_crmecoup
    WHERE id = v_conversation.contact_id;
  END IF;

  -- Buscar canal (garantidamente não-nulo aqui).
  SELECT * INTO v_channel
  FROM channels_crmecoup
  WHERE id = v_conversation.channel_id;

  -- Disparar automacoes com contexto completo.
  -- ONDA3: direction, channel_id e channel_type incluidos no trigger_data
  -- para que automation_trigger_matches() possa filtrar por eles.
  PERFORM trigger_automation(
    'new_message',
    NEW.org_id,
    jsonb_build_object(
      'message_id',  NEW.id,
      'body',        NEW.body,
      'media_url',   NEW.media_url,
      'timestamp',   NEW.created_at,
      'direction',   NEW.direction,
      'channel_id',  v_conversation.channel_id,
      'channel_type', v_channel.type
    ),
    jsonb_build_object(
      'message',      row_to_json(NEW),
      'contact',      row_to_json(v_contact),
      'channel',      row_to_json(v_channel),
      'conversation', row_to_json(v_conversation)
    )
  );

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.trigger_automation_on_new_message IS
  'Dispara automacoes de new_message. Pula gracefully conversas orfas (channel_id IS NULL) '
  'para evitar erro 55000 "record not assigned yet". Fase 68 pendencia pre-merge.';
