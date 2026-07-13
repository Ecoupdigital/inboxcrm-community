-- =====================================================
-- Fase 64 Plano 02 Tarefa 2:
-- Restaura filtros de trigger_config no disparo de automacoes.
--
-- Tres objetos:
--   2a. automation_trigger_matches() - matcher por tipo de trigger
--   2b. trigger_automation() v2      - filtra pelo matcher no loop
--   2c. trigger_automation_on_new_message() v2 - out + anti-loop guard
--
-- Contexto:
--   - trigger_automation() atual: seleciona so por org+type+is_active (sem filtro).
--   - trigger_automation_on_new_message(): so direction='in' hardcoded; nao passa
--     direction/channel_type no trigger_data.
--   - Automacoes existentes sem direction continuam so-inbound (default do matcher).
--   - Guard anti-loop: mensagens out com automation_sent=true ou campaign_id nunca
--     re-disparam automacao (marcador gravado pelo executor, Fase 64-01).
--
-- Blast radius validado:
--   - 3 automacoes new_message ativas: config {} ou {direction:'in'}.
--     Com v_dir default='in', matcher retorna true para direction='in' e false para
--     direction='out' em todas elas - identico ao comportamento atual.
--   - 0 automacoes deal_stage_change / tag_added ativas com config nao-vazia.
--
-- Rollback (manual, se necessario):
--   -- Definicao LIVE antes desta migration (dump capturado em 2026-06-12):
--
--   -- trigger_automation (versao pre-64-02):
--   CREATE OR REPLACE FUNCTION trigger_automation(
--     p_trigger_type TEXT, p_org_id UUID,
--     p_trigger_data JSONB, p_context JSONB DEFAULT '{}'::JSONB
--   ) RETURNS TABLE(automation_id UUID, execution_id UUID)
--   LANGUAGE plpgsql SECURITY DEFINER AS $rollback$
--   DECLARE
--     v_automation RECORD;
--     v_execution_id UUID;
--   BEGIN
--     FOR v_automation IN
--       SELECT id, name FROM automations_crmecoup
--       WHERE org_id = p_org_id
--         AND trigger_type = p_trigger_type
--         AND is_active = true
--     LOOP
--       v_execution_id := execute_automation_immediately(
--         v_automation.id, p_org_id, p_trigger_data, p_context);
--       automation_id := v_automation.id;
--       execution_id  := v_execution_id;
--       RETURN NEXT;
--     END LOOP;
--   END; $rollback$;
--
--   -- trigger_automation_on_new_message (versao pre-64-02):
--   CREATE OR REPLACE FUNCTION trigger_automation_on_new_message()
--   RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $rollback$
--   DECLARE v_contact RECORD; v_channel RECORD; v_conversation RECORD;
--   BEGIN
--     IF NEW.direction = 'in' THEN
--       SELECT * INTO v_conversation FROM conversations_crmecoup WHERE id = NEW.conversation_id;
--       IF v_conversation.contact_id IS NOT NULL THEN
--         SELECT * INTO v_contact FROM contacts_crmecoup WHERE id = v_conversation.contact_id;
--       END IF;
--       IF v_conversation.channel_id IS NOT NULL THEN
--         SELECT * INTO v_channel FROM channels_crmecoup WHERE id = v_conversation.channel_id;
--       END IF;
--       PERFORM trigger_automation('new_message', NEW.org_id,
--         jsonb_build_object('message_id', NEW.id, 'body', NEW.body,
--           'media_url', NEW.media_url, 'timestamp', NEW.created_at),
--         jsonb_build_object('message', row_to_json(NEW),
--           'contact', row_to_json(v_contact), 'channel', row_to_json(v_channel),
--           'conversation', row_to_json(v_conversation)));
--     END IF;
--     RETURN NEW;
--   END; $rollback$;
--
--   DROP FUNCTION IF EXISTS automation_trigger_matches(text, jsonb, jsonb);
-- =====================================================

-- =====================================================
-- 2a. Matcher: automation_trigger_matches
-- =====================================================
-- Decide se a config de trigger de uma automacao corresponde ao trigger_data
-- do evento. Regra geral: se o campo de filtro nao esta configurado, passa.
--
-- new_message:
--   - direction: default='in' (historico); 'both' aceita qualquer direcao.
--   - channel: comparacao case-insensitive contra trigger_data.channel_type.
-- deal_stage_change:
--   - pipeline_id, from_stage, to_stage: compara UUIDs (texto).
-- tag_added:
--   - tag_name: case-insensitive.
-- Demais tipos: retorna true (sem filtro configuravel no form).
CREATE OR REPLACE FUNCTION automation_trigger_matches(
  p_trigger_type text,
  p_config       jsonb,
  p_trigger_data jsonb
) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_dir      text;
  v_msg_dir  text;
  v_channel  text;
BEGIN
  IF p_trigger_type = 'new_message' THEN
    -- Default historico: automacao sem direction so dispara inbound.
    v_dir     := COALESCE(NULLIF(p_config->>'direction', ''), 'in');
    v_msg_dir := COALESCE(p_trigger_data->>'direction', 'in');

    -- 'both' aceita qualquer direcao; caso contrario precisa igualar.
    IF v_dir <> 'both' AND v_dir <> v_msg_dir THEN
      RETURN false;
    END IF;

    -- Filtro de canal (opcional): TYPE do canal, case-insensitive.
    v_channel := NULLIF(p_config->>'channel', '');
    IF v_channel IS NOT NULL
       AND lower(v_channel) <> lower(COALESCE(p_trigger_data->>'channel_type', ''))
    THEN
      RETURN false;
    END IF;

    RETURN true;

  ELSIF p_trigger_type = 'deal_stage_change' THEN
    -- pipeline_id, from_stage (= old_stage), to_stage (= new_stage): UUIDs como texto.
    IF NULLIF(p_config->>'pipeline_id', '') IS NOT NULL
       AND p_config->>'pipeline_id' <> COALESCE(p_trigger_data->>'pipeline_id', '')
    THEN RETURN false; END IF;

    IF NULLIF(p_config->>'from_stage', '') IS NOT NULL
       AND p_config->>'from_stage' <> COALESCE(p_trigger_data->>'old_stage', '')
    THEN RETURN false; END IF;

    IF NULLIF(p_config->>'to_stage', '') IS NOT NULL
       AND p_config->>'to_stage' <> COALESCE(p_trigger_data->>'new_stage', '')
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'tag_added' THEN
    -- tag_name: case-insensitive.
    IF NULLIF(p_config->>'tag_name', '') IS NOT NULL
       AND lower(p_config->>'tag_name') <> lower(COALESCE(p_trigger_data->>'tag_name', ''))
    THEN RETURN false; END IF;

    RETURN true;

  END IF;

  -- Demais tipos (new_contact, deal_created, scheduled, webhook, manual): sem filtro.
  RETURN true;
END;
$$;

COMMENT ON FUNCTION automation_trigger_matches IS
  'ONDA3: Filtra automacoes por trigger_config vs trigger_data. Default direction=in para new_message preserva historico.';

-- =====================================================
-- 2b. trigger_automation v2
-- Adiciona filtro pelo matcher no loop de automacoes ativas.
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation(
  p_trigger_type text,
  p_org_id       uuid,
  p_trigger_data jsonb,
  p_context      jsonb DEFAULT '{}'::jsonb
) RETURNS TABLE(automation_id uuid, execution_id uuid)
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_automation  RECORD;
  v_execution_id uuid;
BEGIN
  RAISE NOTICE '[trigger_automation] Trigger type: %, Org: %', p_trigger_type, p_org_id;

  FOR v_automation IN
    SELECT id, name, trigger_config
    FROM automations_crmecoup
    WHERE org_id        = p_org_id
      AND trigger_type  = p_trigger_type
      AND is_active     = true
  LOOP
    -- ONDA3 AUT-07/15: so dispara se trigger_config corresponde ao evento.
    IF NOT automation_trigger_matches(p_trigger_type, v_automation.trigger_config, p_trigger_data) THEN
      RAISE NOTICE '[trigger_automation] Skipped automation % (%) - trigger_config mismatch',
        v_automation.id, v_automation.name;
      CONTINUE;
    END IF;

    RAISE NOTICE '[trigger_automation] Found automation: % (%)', v_automation.id, v_automation.name;

    v_execution_id := execute_automation_immediately(
      v_automation.id,
      p_org_id,
      p_trigger_data,
      p_context
    );

    automation_id := v_automation.id;
    execution_id  := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION trigger_automation IS
  'v2 ONDA3: Dispara automacoes com filtro por trigger_config via automation_trigger_matches().';

-- =====================================================
-- 2c. trigger_automation_on_new_message v2
-- Suporte a direction=out com guard anti-loop.
-- Adiciona direction/channel_id/channel_type no trigger_data.
-- =====================================================
CREATE OR REPLACE FUNCTION trigger_automation_on_new_message()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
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

  -- Buscar contato.
  IF v_conversation.contact_id IS NOT NULL THEN
    SELECT * INTO v_contact
    FROM contacts_crmecoup
    WHERE id = v_conversation.contact_id;
  END IF;

  -- Buscar canal.
  IF v_conversation.channel_id IS NOT NULL THEN
    SELECT * INTO v_channel
    FROM channels_crmecoup
    WHERE id = v_conversation.channel_id;
  END IF;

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
$$;

COMMENT ON FUNCTION trigger_automation_on_new_message IS
  'v2 ONDA3: Dispara automacoes para new_message in e out (com guard anti-loop). Inclui direction/channel_type no trigger_data.';
