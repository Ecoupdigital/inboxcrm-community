-- Fase 70-01: busca server-side full-text em mensagens (INBOX-MEL-01)
-- Coluna tsvector GERADA (portuguese) sobre body + índice GIN CONCURRENTLY.
-- Aditiva: coluna nova nullable-safe (STORED, derivada), índice concurrently.
-- ATENÇÃO: CREATE INDEX CONCURRENTLY não pode rodar dentro de transação.
-- Aplicar via psql direto (statement-a-statement, sem wrapper BEGIN/COMMIT).

-- 1. Coluna tsvector gerada (STORED). 'portuguese' = dicionário pt-BR do PG.
ALTER TABLE public.messages_crmecoup
  ADD COLUMN IF NOT EXISTS body_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('portuguese', coalesce(body, ''))) STORED;

-- 2. Índice GIN CONCURRENTLY (messages_crmecoup é grande; não pode lockar a tabela).
--    IF NOT EXISTS para idempotência; CONCURRENTLY fora de transação.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_body_tsv
  ON public.messages_crmecoup USING gin (body_tsv);

-- 3. Índice de apoio para filtro por canal/data já existente? messages tem org_id+created_at;
--    garantir índice (org_id, created_at desc) p/ o ORDER do RPC.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_messages_org_created
  ON public.messages_crmecoup (org_id, created_at DESC);

-- 4. RPC de busca. SECURITY DEFINER + filtro explícito por p_org_id derivado de get_current_org_id()
--    para não vazar entre orgs. Retorna 1 linha por MENSAGEM casada (com a conversa e o trecho).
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
    SELECT cv.id AS conversation_id, cv.channel_id
    FROM conversations_crmecoup cv
    CROSS JOIN org
    WHERE cv.org_id = org.oid
      AND cv.deleted_at IS NULL
  )
  SELECT
    m.id,
    m.conversation_id,
    m.contact_id,
    c.name,
    cc.channel_id,
    m.body,
    ts_headline('portuguese', coalesce(m.body, ''),
                websearch_to_tsquery('portuguese', p_query),
                'MaxFragments=1, MaxWords=12, MinWords=4, StartSel=<<, StopSel=>>') AS snippet,
    m.direction,
    m.created_at,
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
  ORDER BY rank DESC, m.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
$$;

COMMENT ON FUNCTION public.search_conversations(text, uuid, timestamptz, timestamptz, int, int) IS
  'Fase 70-01: busca full-text (portuguese) em messages_crmecoup da org atual (get_current_org_id). Filtros opcionais canal/data. Retorna trecho via ts_headline. Exclui notas privadas.';

GRANT EXECUTE ON FUNCTION public.search_conversations(text, uuid, timestamptz, timestamptz, int, int)
  TO authenticated, service_role;
