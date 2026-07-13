-- Fase 65-01 (IA-06/IA-12): modelo de embedding por documento + filtro na busca.
ALTER TABLE knowledge_base_crmecoup ADD COLUMN IF NOT EXISTS embedding_model TEXT;

COMMENT ON COLUMN knowledge_base_crmecoup.embedding_model IS
  'Modelo OpenAI que gerou o embedding desta row. Busca filtra por modelo para nunca comparar espacos vetoriais diferentes.';

-- Backfill: todos os docs existentes em PROD (3 rows, source_type=manual) foram indexados
-- pelo caminho ai-embeddings, que usa o embedding_model da config da org
-- (text-embedding-3-small desde a fase 29-03). Verificado live em 2026-06-12.
UPDATE knowledge_base_crmecoup SET embedding_model = 'text-embedding-3-small'
WHERE embedding_model IS NULL;

-- Assinatura nova com filtro de modelo. DROP antes do CREATE: adicionar parametro via
-- CREATE OR REPLACE criaria OVERLOAD e o rpc do PostgREST ficaria ambiguo.
DROP FUNCTION IF EXISTS search_knowledge_base(vector, double precision, integer, uuid);

CREATE OR REPLACE FUNCTION search_knowledge_base(
  query_embedding vector(1536),
  match_threshold float DEFAULT 0.7,
  match_count int DEFAULT 5,
  filter_org_id uuid DEFAULT NULL,
  filter_embedding_model text DEFAULT NULL
)
RETURNS TABLE (id uuid, title text, content text, similarity float, metadata_json jsonb)
LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  SELECT kb.id, kb.title, kb.content,
    1 - (kb.embedding <=> query_embedding) AS similarity,
    kb.metadata_json
  FROM knowledge_base_crmecoup kb
  WHERE (filter_org_id IS NULL OR kb.org_id = filter_org_id)
    AND (filter_embedding_model IS NULL OR kb.embedding_model = filter_embedding_model)
    AND 1 - (kb.embedding <=> query_embedding) > match_threshold
  ORDER BY kb.embedding <=> query_embedding
  LIMIT match_count;
END; $$;
