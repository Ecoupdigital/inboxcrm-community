-- Fase 70-03: paginação cursor da lista de conversas + counts server-side (INBOX-MEL-05/06/10)
-- depends_on: 70-02 (unread_count coluna existe em conversations_crmecoup)
-- Aditiva: 2 RPCs novas + 1 índice CONCURRENTLY.

-- 1. Índice keyset para paginação estável (org_id, last_message_at DESC, id DESC)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_conversations_org_lastmsg
  ON public.conversations_crmecoup (org_id, last_message_at DESC NULLS LAST, id DESC)
  WHERE deleted_at IS NULL;

-- 2. RPC list_conversations_page — keyset cursor por last_message_at + id.
--    Quando p_waiting=true, ordena por waiting_since ASC (aba Aguardando).
--    Filtros: status, channel, assignee, read, waiting, priority, tag_ids, date range.
CREATE OR REPLACE FUNCTION public.list_conversations_page(
  p_status        text DEFAULT NULL,    -- 'open'|'closed'|'assigned'|'snoozed'|NULL(all exceto snoozed)
  p_channel_id    uuid DEFAULT NULL,
  p_assignee      text DEFAULT NULL,    -- 'me'|'unassigned'|<uuid>|NULL
  p_read          text DEFAULT NULL,    -- 'read'|'unread'|NULL
  p_waiting       boolean DEFAULT false, -- true => só waiting_since IS NOT NULL, ordem ASC
  p_priority      text DEFAULT NULL,
  p_tag_ids       uuid[] DEFAULT NULL,  -- conversa cujo contato tem ao menos 1 das tags
  p_date_from     timestamptz DEFAULT NULL,  -- last_message_at >=
  p_date_to       timestamptz DEFAULT NULL,
  p_cursor_ts     timestamptz DEFAULT NULL,  -- keyset: pega registros antes deste ts (DESC)
  p_cursor_id     uuid DEFAULT NULL,
  p_limit         int DEFAULT 30
)
RETURNS TABLE (
  id uuid, contact_id uuid, channel_id uuid, status text, assignee_id uuid,
  last_message_at timestamptz, is_read boolean, unread_count integer, created_at timestamptz,
  updated_at timestamptz, priority text, waiting_since timestamptz, first_reply_at timestamptz,
  snoozed_until timestamptz, last_inbound_message_at timestamptz,
  is_ai_enabled boolean, handover_reason text, handed_over_at timestamptz,
  handed_over_by uuid, temporarily_ai_due_to_no_attendant boolean,
  last_message_from text, last_attendant_message_at timestamptz,
  first_attendant_message_at timestamptz, outside_hours_replied_at timestamptz,
  contact_name text, contact_phone text, contact_email text, contact_avatar_url text,
  channel_type text, channel_provider text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid;
  v_uid uuid;
BEGIN
  v_org := public.get_current_org_id();
  v_uid := auth.uid();

  IF v_org IS NULL THEN
    RETURN;
  END IF;

  IF p_waiting THEN
    -- Aba "Aguardando resposta": ordem por waiting_since ASC (mais antigo primeiro)
    RETURN QUERY
    SELECT cv.id, cv.contact_id, cv.channel_id, cv.status, cv.assignee_id,
           cv.last_message_at, cv.is_read, cv.unread_count, cv.created_at, cv.updated_at,
           cv.priority, cv.waiting_since, cv.first_reply_at, cv.snoozed_until, cv.last_inbound_message_at,
           cv.is_ai_enabled, cv.handover_reason, cv.handed_over_at,
           cv.handed_over_by, cv.temporarily_ai_due_to_no_attendant,
           cv.last_message_from, cv.last_attendant_message_at,
           cv.first_attendant_message_at, cv.outside_hours_replied_at,
           c.name, c.phone, c.email, c.avatar_url,
           ch.type, ch.provider
    FROM conversations_crmecoup cv
    LEFT JOIN contacts_crmecoup c ON c.id = cv.contact_id
    LEFT JOIN channels_crmecoup ch ON ch.id = cv.channel_id
    WHERE cv.org_id = v_org
      AND cv.deleted_at IS NULL
      AND cv.waiting_since IS NOT NULL
      AND (p_status IS NULL OR cv.status = p_status)
      AND (p_channel_id IS NULL OR cv.channel_id = p_channel_id)
      AND (p_assignee IS NULL
           OR (p_assignee = 'me' AND cv.assignee_id = v_uid)
           OR (p_assignee = 'unassigned' AND cv.assignee_id IS NULL)
           OR (p_assignee NOT IN ('me','unassigned') AND cv.assignee_id = p_assignee::uuid))
      AND (p_priority IS NULL OR cv.priority = p_priority)
      AND (p_tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM contact_tags_crmecoup ct
            WHERE ct.contact_id = cv.contact_id AND ct.tag_id = ANY(p_tag_ids)))
      AND (p_cursor_ts IS NULL OR cv.waiting_since > p_cursor_ts
           OR (cv.waiting_since = p_cursor_ts AND cv.id > p_cursor_id))
    ORDER BY cv.waiting_since ASC NULLS LAST, cv.id ASC
    LIMIT LEAST(GREATEST(p_limit, 1), 100);
  ELSE
    -- Lista padrão: ordem por last_message_at DESC (mais recente primeiro)
    RETURN QUERY
    SELECT cv.id, cv.contact_id, cv.channel_id, cv.status, cv.assignee_id,
           cv.last_message_at, cv.is_read, cv.unread_count, cv.created_at, cv.updated_at,
           cv.priority, cv.waiting_since, cv.first_reply_at, cv.snoozed_until, cv.last_inbound_message_at,
           cv.is_ai_enabled, cv.handover_reason, cv.handed_over_at,
           cv.handed_over_by, cv.temporarily_ai_due_to_no_attendant,
           cv.last_message_from, cv.last_attendant_message_at,
           cv.first_attendant_message_at, cv.outside_hours_replied_at,
           c.name, c.phone, c.email, c.avatar_url,
           ch.type, ch.provider
    FROM conversations_crmecoup cv
    LEFT JOIN contacts_crmecoup c ON c.id = cv.contact_id
    LEFT JOIN channels_crmecoup ch ON ch.id = cv.channel_id
    WHERE cv.org_id = v_org
      AND cv.deleted_at IS NULL
      AND (p_status IS NULL OR cv.status = p_status)
      AND (p_status IS NOT NULL OR cv.status <> 'snoozed') -- esconde snoozed quando status=NULL (all)
      AND (p_channel_id IS NULL OR cv.channel_id = p_channel_id)
      AND (p_assignee IS NULL
           OR (p_assignee = 'me' AND cv.assignee_id = v_uid)
           OR (p_assignee = 'unassigned' AND cv.assignee_id IS NULL)
           OR (p_assignee NOT IN ('me','unassigned') AND cv.assignee_id = p_assignee::uuid))
      AND (p_read IS NULL
           OR (p_read = 'unread' AND COALESCE(cv.unread_count, 0) > 0)
           OR (p_read = 'read' AND COALESCE(cv.unread_count, 0) = 0))
      AND (p_priority IS NULL OR cv.priority = p_priority)
      AND (p_date_from IS NULL OR cv.last_message_at >= p_date_from)
      AND (p_date_to IS NULL OR cv.last_message_at <= p_date_to)
      AND (p_tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM contact_tags_crmecoup ct
            WHERE ct.contact_id = cv.contact_id AND ct.tag_id = ANY(p_tag_ids)))
      AND (p_cursor_ts IS NULL
           OR (cv.last_message_at < p_cursor_ts)
           OR (cv.last_message_at = p_cursor_ts AND cv.id < p_cursor_id))
    ORDER BY cv.last_message_at DESC NULLS LAST, cv.id DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 100);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_conversations_page TO authenticated, service_role;

COMMENT ON FUNCTION public.list_conversations_page IS
  'Fase 70-03: lista de conversas paginada por cursor keyset (last_message_at DESC + id DESC). p_waiting=true inverte para waiting_since ASC. Filtros: status/channel/assignee/read/waiting/priority/tags/datas.';

-- 3. RPC get_conversation_counts — counts aggregados server-side (não precisam carregar tudo).
CREATE OR REPLACE FUNCTION public.get_conversation_counts()
RETURNS TABLE (
  total int, open int, assigned int, closed int, snoozed int,
  unread int, unassigned int, waiting int, my_assigned int
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH ctx AS (SELECT public.get_current_org_id() AS oid, auth.uid() AS uid)
  SELECT
    count(*)::int,
    count(*) FILTER (WHERE cv.status = 'open')::int,
    count(*) FILTER (WHERE cv.status = 'assigned')::int,
    count(*) FILTER (WHERE cv.status = 'closed')::int,
    count(*) FILTER (WHERE cv.status = 'snoozed')::int,
    count(*) FILTER (WHERE COALESCE(cv.unread_count, 0) > 0)::int,
    count(*) FILTER (WHERE cv.assignee_id IS NULL AND cv.status <> 'closed')::int,
    count(*) FILTER (WHERE cv.waiting_since IS NOT NULL)::int,
    count(*) FILTER (WHERE cv.assignee_id = (SELECT uid FROM ctx))::int
  FROM conversations_crmecoup cv, ctx
  WHERE cv.org_id = ctx.oid AND cv.deleted_at IS NULL;
$$;

GRANT EXECUTE ON FUNCTION public.get_conversation_counts TO authenticated, service_role;

COMMENT ON FUNCTION public.get_conversation_counts IS
  'Fase 70-03: counts agregados da lista de conversas (total/open/assigned/closed/snoozed/unread/unassigned/waiting/my_assigned) sem carregar todas as linhas.';
