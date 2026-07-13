-- Fase 39-03: Auto-pause AI quando atendente envia msg manual.
-- Trigger AFTER INSERT em messages_crmecoup detecta mensagem humana outbound
-- e flipa conversations_crmecoup.is_ai_enabled = false.
--
-- Heurística "msg é humana" (já que messages_crmecoup não tem sender_user_id):
--   - direction = 'out'
--   - message_type = 'message' (exclui system/activity)
--   - body NÃO começa com '🤖 ' (AI sempre prefixa via automation-executor)
--   - campaign_id IS NULL (campanha não é humano direto)
--   - private IS NOT TRUE (notas internas não pausam)
--
-- Idempotente: só atualiza se atualmente is_ai_enabled = true.

CREATE OR REPLACE FUNCTION pause_ai_on_human_outbound()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Filtros early-return pra performance
  IF NEW.direction <> 'out' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.message_type, 'message') <> 'message' THEN
    RETURN NEW;
  END IF;

  IF NEW.campaign_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.private, false) = true THEN
    RETURN NEW;
  END IF;

  -- AI prefixa msgs com '🤖 ' — qualquer coisa começando com isso é da IA
  IF NEW.body IS NOT NULL AND NEW.body LIKE '🤖 %' THEN
    RETURN NEW;
  END IF;

  -- Msg humana confirmada — pausar IA na conversation (se ainda ativa)
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = false,
    handover_reason = COALESCE(handover_reason, 'human_message_sent'),
    handed_over_at = COALESCE(handed_over_at, now()),
    updated_at = now()
  WHERE id = NEW.conversation_id
    AND is_ai_enabled = true;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pause_ai_on_human_message ON messages_crmecoup;

CREATE TRIGGER trg_pause_ai_on_human_message
  AFTER INSERT ON messages_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION pause_ai_on_human_outbound();

COMMENT ON FUNCTION pause_ai_on_human_outbound() IS
  'Fase 39-03: pausa IA (is_ai_enabled=false) quando atendente envia msg outbound sem prefixo 🤖. Idempotente.';
