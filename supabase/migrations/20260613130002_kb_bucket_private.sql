-- =============================================================================
-- Fase 68-05 Task 3: Tornar bucket knowledge-base-files privado
-- IA-26: bucket público = documentos da org acessíveis por URL anônima
-- =============================================================================

BEGIN;

-- 1. Tornar bucket privado
UPDATE storage.buckets
SET public = false
WHERE id = 'knowledge-base-files';

-- 2. Remover política de leitura pública
DROP POLICY IF EXISTS "Public can read all files" ON storage.objects;

-- Nota: as políticas autenticadas (upload, read, delete) já existem da migration
-- 20250125000001 e continuam válidas — autenticados podem ler seus próprios arquivos.
-- A política "Users can read their org files" usa (storage.foldername(name))[1]
-- que corresponde ao org_id (primeiro segmento do path: org_id/timestamp_nome).

COMMIT;
