-- Fase 75-02: chunking da knowledge base. Docs longos viram N rows (chunks) com overlap.
-- Aditivo e backward-compat: docs antigos ficam com chunk_index=0, chunk_count=1,
-- document_group_id = id (1 chunk implícito). NÃO altera search_knowledge_base
-- (busca por chunk já é o comportamento desejado).

ALTER TABLE knowledge_base_crmecoup
  ADD COLUMN IF NOT EXISTS document_group_id UUID,
  ADD COLUMN IF NOT EXISTS chunk_index INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS chunk_count INT NOT NULL DEFAULT 1;

COMMENT ON COLUMN knowledge_base_crmecoup.document_group_id IS
  'Agrupa chunks de um mesmo documento original. =id para docs single-chunk legados.';

UPDATE knowledge_base_crmecoup SET document_group_id = id WHERE document_group_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_kb_document_group ON knowledge_base_crmecoup(document_group_id);
CREATE INDEX IF NOT EXISTS idx_kb_org_embedding_model ON knowledge_base_crmecoup(org_id, embedding_model);
