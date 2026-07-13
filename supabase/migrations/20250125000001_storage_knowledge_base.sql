-- =====================================================
-- STORAGE BUCKET PARA ARQUIVOS DA BASE DE CONHECIMENTO
-- Migration: 20250125000001_storage_knowledge_base.sql
-- =====================================================

-- 1. Criar bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('knowledge-base-files', 'knowledge-base-files', true)
ON CONFLICT (id) DO NOTHING;

-- 2. Políticas de acesso
CREATE POLICY "Users can upload to their org folder"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'knowledge-base-files' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can read their org files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'knowledge-base-files' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete their org files"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'knowledge-base-files' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM memberships_crmecoup
      WHERE user_id = auth.uid()
    )
  );

-- 3. Permitir acesso público para leitura (necessário para Edge Functions)
CREATE POLICY "Public can read all files"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'knowledge-base-files');
