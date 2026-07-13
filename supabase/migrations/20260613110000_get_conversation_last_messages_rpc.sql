-- Fase 68-03 INBOX-09: RPC eficiente para buscar última mensagem por conversa.
-- DISTINCT ON server-side evita trazer N mensagens por conversa ao frontend.
-- SECURITY INVOKER preserva RLS do chamador.

CREATE OR REPLACE FUNCTION get_conversation_last_messages(p_conversation_ids uuid[])
RETURNS TABLE (id uuid, body text, direction text, created_at timestamptz, conversation_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER AS $$
  SELECT DISTINCT ON (m.conversation_id)
    m.id,
    m.body,
    m.direction,
    m.created_at,
    m.conversation_id
  FROM messages_crmecoup m
  WHERE m.conversation_id = ANY(p_conversation_ids)
    AND m.deleted_at IS NULL
  ORDER BY m.conversation_id, m.created_at DESC;
$$;

COMMENT ON FUNCTION get_conversation_last_messages(uuid[]) IS
  'Retorna a última mensagem (por created_at DESC) de cada conversa no array fornecido. '
  'SECURITY INVOKER: RLS do chamador é respeitado.';
