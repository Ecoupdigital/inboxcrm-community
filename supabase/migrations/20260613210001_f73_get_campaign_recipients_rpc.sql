-- Fase 73-002: destinatarios por campanha (paginacao keyset por created_at,id)
-- Fonte: messages_crmecoup.campaign_id (campaign_messages_crmecoup foi dropada na f68).
-- Defesa em profundidade: EXISTS check contra org da campanha via user_has_org_access_crmecoup.

CREATE OR REPLACE FUNCTION get_campaign_recipients(
  p_campaign_id UUID,
  p_limit INT DEFAULT 50,
  p_cursor_created_at TIMESTAMPTZ DEFAULT NULL,
  p_cursor_id UUID DEFAULT NULL,
  p_status TEXT DEFAULT NULL  -- filtro opcional: queued|sending|sent|failed|cancelled|delivered|read
)
RETURNS TABLE (
  message_id UUID,
  contact_id UUID,
  contact_name TEXT,
  contact_phone TEXT,
  status TEXT,
  error_text TEXT,
  provider_message_id TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  -- Defesa em profundidade: authenticated so ve se tem acesso a org da campanha.
  -- service_role bypassa o check (jwt role = 'service_role').
  -- Detectar service_role pelo JWT claims (nao auth.uid() IS NULL, que e true para anon).
  SELECT m.id, m.contact_id, c.name, c.phone, m.status,
         (m.error_json->>'error') AS error_text,
         m.provider_message_id, m.created_at
  FROM messages_crmecoup m
  LEFT JOIN contacts_crmecoup c ON c.id = m.contact_id
  WHERE m.campaign_id = p_campaign_id
    AND (p_status IS NULL OR m.status = p_status)
    AND (
      p_cursor_created_at IS NULL
      OR (m.created_at, m.id) > (p_cursor_created_at, p_cursor_id)
    )
    -- Guard: service_role passa direto; authenticated precisa ter acesso a org da campanha
    AND (
      current_setting('request.jwt.claims', true)::json->>'role' = 'service_role'
      OR EXISTS (
        SELECT 1 FROM campaigns_crmecoup camp
        WHERE camp.id = p_campaign_id
          AND user_has_org_access_crmecoup(auth.uid(), camp.org_id)
      )
    )
  ORDER BY m.created_at ASC, m.id ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 200);
$$;

-- Lockdown de seguranca:
-- Revogar de PUBLIC/anon antes de conceder seletivamente.
REVOKE ALL ON FUNCTION get_campaign_recipients(UUID,INT,TIMESTAMPTZ,UUID,TEXT) FROM PUBLIC, anon;
-- authenticated pode chamar (frontend usa via supabase-js); o guard interno valida org.
GRANT EXECUTE ON FUNCTION get_campaign_recipients(UUID,INT,TIMESTAMPTZ,UUID,TEXT) TO authenticated, service_role;
