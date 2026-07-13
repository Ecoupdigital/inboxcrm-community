-- ============================================================================
-- Migration 23-04: Supabase Storage bucket kyc-docs (privado)
-- ============================================================================
-- Org-isolated uploads: path kyc-docs/<org_id>/<filename>
-- SELECT/DELETE/UPDATE: service role only (Edge Functions)
-- INSERT: authenticated user com membership owner|reseller_admin na org
--         (org_id extraido do primeiro segmento do path)
-- File size limit: 10MB. MIME types aceitos: image/jpeg, image/png, application/pdf
-- ============================================================================

BEGIN;

-- 1. Criar bucket (idempotente)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'kyc-docs',
  'kyc-docs',
  false,
  10485760, -- 10MB
  ARRAY['image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];

-- 2. Policy INSERT: usuario authenticated com role owner|reseller_admin na org
--    (primeiro segmento do path = org_id, valida via memberships_crmecoup)
DROP POLICY IF EXISTS "kyc_docs_insert_org_admin" ON storage.objects;
CREATE POLICY "kyc_docs_insert_org_admin"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'kyc-docs'
  AND EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
      AND m.role IN ('owner', 'reseller_admin')
      AND m.org_id::text = (storage.foldername(name))[1]
  )
);

-- 3. Policy SELECT: deny all pra authenticated (so service role acessa)
DROP POLICY IF EXISTS "kyc_docs_select_deny" ON storage.objects;
CREATE POLICY "kyc_docs_select_deny"
ON storage.objects
FOR SELECT
TO authenticated
USING (bucket_id != 'kyc-docs');

-- 4. Policy DELETE: deny all pra authenticated
DROP POLICY IF EXISTS "kyc_docs_delete_deny" ON storage.objects;
CREATE POLICY "kyc_docs_delete_deny"
ON storage.objects
FOR DELETE
TO authenticated
USING (bucket_id != 'kyc-docs');

-- 5. Policy UPDATE: deny all pra authenticated
DROP POLICY IF EXISTS "kyc_docs_update_deny" ON storage.objects;
CREATE POLICY "kyc_docs_update_deny"
ON storage.objects
FOR UPDATE
TO authenticated
USING (bucket_id != 'kyc-docs');

-- Post-check fail-fast
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM storage.buckets WHERE id = 'kyc-docs';
  IF v_count != 1 THEN RAISE EXCEPTION 'Bucket kyc-docs not created (count=%)', v_count; END IF;

  SELECT count(*) INTO v_count FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'kyc_docs_%';
  IF v_count < 4 THEN RAISE EXCEPTION 'Expected 4 kyc_docs_* policies, got %', v_count; END IF;

  RAISE NOTICE 'Post-check 23-04 bucket: OK (bucket=1, policies=%)', v_count;
END $$;

COMMIT;
