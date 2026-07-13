-- SECURITY: caller-auth em get_pending_handover_conversations (vazamento de PII cross-org).
-- SECURITY DEFINER + EXECUTE via PUBLIC (anon), corpo só WHERE c.org_id = p_org_id SEM caller-auth
-- → anon/qualquer user passava org_id alheio e recebia contact_name/contact_phone/last_message_body
-- de QUALQUER org. Guard: exige usuário autenticado COM acesso à p_org_id (bloqueia anon + sem-acesso).
CREATE OR REPLACE FUNCTION public.get_pending_handover_conversations(p_org_id uuid)
 RETURNS TABLE(conversation_id uuid, contact_id uuid, contact_name text, contact_phone text, handover_reason text, handed_over_at timestamp with time zone, minutes_waiting integer, last_message_body text, last_message_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    c.id,
    c.contact_id,
    ct.name,
    ct.phone,
    c.handover_reason,
    c.handed_over_at,
    EXTRACT(EPOCH FROM (NOW() - c.handed_over_at))::INTEGER / 60 as minutes_waiting,
    m.body,
    m.sent_at
  FROM conversations_crmecoup c
  INNER JOIN contacts_crmecoup ct ON c.contact_id = ct.id
  LEFT JOIN LATERAL (
    SELECT body, created_at AS sent_at
    FROM messages_crmecoup
    WHERE messages_crmecoup.conversation_id = c.id
    ORDER BY created_at DESC
    LIMIT 1
  ) m ON true
  WHERE c.org_id = p_org_id
    AND c.is_ai_enabled = false
    AND c.handed_over_at IS NOT NULL
  ORDER BY c.handed_over_at ASC;
END;
$function$;
