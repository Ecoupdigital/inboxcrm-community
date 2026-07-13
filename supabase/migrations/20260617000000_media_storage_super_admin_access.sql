-- Migration: media-files storage policies honram super_admin (ECO-123)
-- ============================================================================
-- Bug: ao enviar imagem no Inbox de uma org onde o usuario NAO e membro direto
-- (super_admin / staff de suporte), o upload pro bucket media-files falha com
-- "new row violates row-level security policy".
--
-- Causa: as policies do bucket (20250916190000_setup_media_storage.sql) checam
-- membership DIRETA via EXISTS(memberships_crmecoup) cru, sem incluir super_admin.
-- O resto do app usa os helpers user_has_org_access_crmecoup / user_has_org_role_crmecoup,
-- que JA incluem is_super_admin_crmecoup (20260415000001_fix_rls_super_admin_bypass.sql).
-- Por isso o super_admin VE a conversa e as mensagens, mas o INSERT no storage nega.
--
-- Reseller continua precisando do membership temporario de impersonacao pra escrever
-- (decisao da Fase 55-03, 20260607000000), entao NAO incluimos o helper de reseller aqui:
-- o membership temp ja casa o EXISTS(memberships) existente. So falta o super_admin.
--
-- Fix: re-aplicar as 4 policies authenticated (INSERT/SELECT/UPDATE/DELETE) do bucket
-- media-files adicionando "OR is_super_admin_crmecoup(auth.uid())". Aditivo, mesma regra
-- usada pra ver/escrever a conversa. A policy "Public can view media files" fica intacta.
-- ============================================================================

BEGIN;

-- ===== INSERT (o bloqueador do bug) =====
DROP POLICY IF EXISTS "Authenticated users can upload media files" ON storage.objects;
CREATE POLICY "Authenticated users can upload media files" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'media-files' AND (
    EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.user_id = auth.uid()
      AND (storage.foldername(name))[2] = m.org_id::text
    )
    OR public.is_super_admin_crmecoup(auth.uid())
  )
);

-- ===== SELECT (authenticated) =====
DROP POLICY IF EXISTS "Users can view media files from their org" ON storage.objects;
CREATE POLICY "Users can view media files from their org" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'media-files' AND (
    EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.user_id = auth.uid()
      AND (storage.foldername(name))[2] = m.org_id::text
    )
    OR public.is_super_admin_crmecoup(auth.uid())
  )
);

-- ===== UPDATE =====
DROP POLICY IF EXISTS "Users can update media files from their org" ON storage.objects;
CREATE POLICY "Users can update media files from their org" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'media-files' AND (
    EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.user_id = auth.uid()
      AND (storage.foldername(name))[2] = m.org_id::text
    )
    OR public.is_super_admin_crmecoup(auth.uid())
  )
);

-- ===== DELETE =====
DROP POLICY IF EXISTS "Users can delete media files from their org" ON storage.objects;
CREATE POLICY "Users can delete media files from their org" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'media-files' AND (
    EXISTS (
      SELECT 1 FROM public.memberships_crmecoup m
      WHERE m.user_id = auth.uid()
      AND (storage.foldername(name))[2] = m.org_id::text
    )
    OR public.is_super_admin_crmecoup(auth.uid())
  )
);

-- ===== Post-check: as 4 policies authenticated mencionam super_admin =====
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname IN (
      'Authenticated users can upload media files',
      'Users can view media files from their org',
      'Users can update media files from their org',
      'Users can delete media files from their org'
    )
    AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) LIKE '%is_super_admin_crmecoup%';
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'Post-check ECO-123 falhou: esperava 4 policies media-files com is_super_admin_crmecoup, encontrou %', v_count;
  END IF;
  RAISE NOTICE 'Post-check ECO-123: OK (4 policies media-files honram super_admin)';
END $$;

COMMIT;
