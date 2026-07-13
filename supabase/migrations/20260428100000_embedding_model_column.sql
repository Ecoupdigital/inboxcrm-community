-- Migration: 20260428100000_embedding_model_column.sql
-- Description: Adiciona coluna embedding_model para configuracao por org

ALTER TABLE ai_configurations_crmecoup
  ADD COLUMN IF NOT EXISTS embedding_model TEXT DEFAULT NULL;

COMMENT ON COLUMN ai_configurations_crmecoup.embedding_model IS
  'Modelo de embedding a usar para esta org. NULL = text-embedding-3-small (default). Opcoes: text-embedding-ada-002, text-embedding-3-small, text-embedding-3-large.';

-- Post-check
DO $$
DECLARE
  v_col_exists boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'ai_configurations_crmecoup'
    AND column_name = 'embedding_model'
  ) INTO v_col_exists;

  IF NOT v_col_exists THEN
    RAISE EXCEPTION 'embedding_model column not found after migration';
  END IF;
END $$;
