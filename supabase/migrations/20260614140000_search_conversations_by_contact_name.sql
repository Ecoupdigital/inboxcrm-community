-- search_conversations: alem do FTS sobre o corpo da mensagem, casar tambem por
-- NOME DO CONTATO. Bug de UX real: buscar uma conversa pelo nome da pessoa (>= 3
-- chars, que cai na FTS) nao achava nada, pois a RPC so filtrava por m.body_tsv.
-- A busca < 3 chars (client-side) ja casava nome -> comportamento inconsistente.
--
-- Estrategia: dois CTEs unidos.
--   body_matches: messages cujo body_tsv casa a query (rank por ts_rank).
--   name_matches: conversas cujo contato.name casa ILIKE (1 linha por conversa,
--     mensagem mais recente como preview, rank 0), excluindo as ja em body_matches.
-- Mesma assinatura e shape de retorno (compat total com o frontend).

CREATE OR REPLACE FUNCTION public.search_conversations(
  p_query        text,
  p_channel_id   uuid    DEFAULT NULL,
  p_date_from    timestamptz DEFAULT NULL,
  p_date_to      timestamptz DEFAULT NULL,
  p_limit        int     DEFAULT 30,
  p_offset       int     DEFAULT 0
)
RETURNS TABLE (
  message_id      uuid,
  conversation_id uuid,
  contact_id      uuid,
  contact_name    text,
  channel_id      uuid,
  body            text,
  snippet         text,
  direction       text,
  created_at      timestamptz,
  rank            real
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH org AS (SELECT public.get_current_org_id() AS oid),
  conv_channels AS (
    SELECT cv.id AS conversation_id, cv.channel_id, cv.contact_id
    FROM conversations_crmecoup cv
    CROSS JOIN org
    WHERE cv.org_id = org.oid
      AND cv.deleted_at IS NULL
  ),
  body_matches AS (
    SELECT
      m.id              AS message_id,
      m.conversation_id AS conversation_id,
      m.contact_id      AS contact_id,
      c.name            AS contact_name,
      cc.channel_id     AS channel_id,
      m.body            AS body,
      ts_headline('portuguese', coalesce(m.body, ''),
                  websearch_to_tsquery('portuguese', p_query),
                  'MaxFragments=1, MaxWords=12, MinWords=4, StartSel=<<, StopSel=>>') AS snippet,
      m.direction       AS direction,
      m.created_at      AS created_at,
      ts_rank(m.body_tsv, websearch_to_tsquery('portuguese', p_query)) AS rank
    FROM public.messages_crmecoup m
    CROSS JOIN org
    JOIN conv_channels cc ON cc.conversation_id = m.conversation_id
    LEFT JOIN public.contacts_crmecoup c ON c.id = m.contact_id
    WHERE p_query IS NOT NULL AND length(trim(p_query)) > 0
      AND m.org_id = org.oid
      AND m.private IS NOT TRUE
      AND m.body_tsv @@ websearch_to_tsquery('portuguese', p_query)
      AND (p_channel_id IS NULL OR cc.channel_id = p_channel_id)
      AND (p_date_from IS NULL OR m.created_at >= p_date_from)
      AND (p_date_to   IS NULL OR m.created_at <= p_date_to)
  ),
  name_matches AS (
    SELECT DISTINCT ON (cc.conversation_id)
      lm.id              AS message_id,
      cc.conversation_id AS conversation_id,
      cc.contact_id      AS contact_id,
      c.name             AS contact_name,
      cc.channel_id      AS channel_id,
      lm.body            AS body,
      NULL::text         AS snippet,
      lm.direction       AS direction,
      coalesce(lm.created_at, now()) AS created_at,
      0.0::real          AS rank
    FROM conv_channels cc
    CROSS JOIN org
    JOIN public.contacts_crmecoup c ON c.id = cc.contact_id
    LEFT JOIN LATERAL (
      SELECT m2.id, m2.body, m2.direction, m2.created_at
      FROM public.messages_crmecoup m2
      WHERE m2.conversation_id = cc.conversation_id
        AND m2.private IS NOT TRUE
      ORDER BY m2.created_at DESC
      LIMIT 1
    ) lm ON true
    WHERE p_query IS NOT NULL AND length(trim(p_query)) > 0
      AND c.name ILIKE '%' || p_query || '%'
      AND (p_channel_id IS NULL OR cc.channel_id = p_channel_id)
      AND NOT EXISTS (
        SELECT 1 FROM body_matches bm WHERE bm.conversation_id = cc.conversation_id
      )
    ORDER BY cc.conversation_id, lm.created_at DESC
  )
  SELECT message_id, conversation_id, contact_id, contact_name, channel_id,
         body, snippet, direction, created_at, rank
  FROM (
    SELECT * FROM body_matches
    UNION ALL
    SELECT * FROM name_matches
  ) u
  ORDER BY rank DESC, created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
$$;
