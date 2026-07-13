-- Fase 62 (auditoria 2026-06-11, onda 1) — INBOX-03/06 + INBOX-02/05 (camada DB)
-- 1. Mensagem inbound marca conversa como nao-lida (is_read=false).
-- 2. Qualquer mensagem nova nao-privada (in/out) ressuscita conversa soft-deletada
--    (deleted_at=NULL) — rede de seguranca cobrindo uazapi/instagram/cloud/gupshup/
--    campanhas/automacoes de uma vez.
-- Exclui notas privadas (private=true) e mensagens activity/system.
-- SECURITY DEFINER: segue o padrao de update_conversation_last_inbound, para o
-- UPDATE em conversations funcionar mesmo quando o INSERT vem de usuario com RLS.

CREATE OR REPLACE FUNCTION fn_message_unread_undelete()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direction = 'in' THEN
    UPDATE conversations_crmecoup
       SET is_read = false,
           deleted_at = NULL
     WHERE id = NEW.conversation_id
       AND (is_read = true OR deleted_at IS NOT NULL);
  ELSE
    UPDATE conversations_crmecoup
       SET deleted_at = NULL
     WHERE id = NEW.conversation_id
       AND deleted_at IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_message_unread_undelete ON messages_crmecoup;
CREATE TRIGGER trg_message_unread_undelete
AFTER INSERT ON messages_crmecoup
FOR EACH ROW
WHEN (
  NEW.private IS NOT TRUE
  AND (NEW.message_type IS NULL OR NEW.message_type = 'message')
)
EXECUTE FUNCTION fn_message_unread_undelete();

COMMENT ON FUNCTION fn_message_unread_undelete() IS
  'Fase 62: inbound -> is_read=false; qualquer msg nova nao-privada -> deleted_at=NULL (undelete).';
