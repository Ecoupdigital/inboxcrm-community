-- Gerado por gen-baseline.sh. Buckets + policies de storage.objects do PROD.
-- storage.objects já existe na imagem base (auth/storage schemas gerenciados).

-- Buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('avatars', 'avatars', 't', '5242880', '{image/jpeg,image/png,image/gif,image/webp}'::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('company-logos', 'company-logos', 't', NULL, NULL::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('deal-attachments', 'deal-attachments', 'f', '26214400', NULL::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('exports', 'exports', 'f', '5368709120', NULL::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('knowledge-base-files', 'knowledge-base-files', 'f', NULL, NULL::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('kyc-docs', 'kyc-docs', 'f', '10485760', '{image/jpeg,image/png,application/pdf}'::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('media-files', 'media-files', 't', '52428800', '{image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime,video/x-msvideo,audio/mpeg,audio/wav,audio/ogg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain}'::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Policies de storage.objects (extraídas de pg_dump -t storage.objects, idempotentes via DROP POLICY IF EXISTS)
DROP POLICY IF EXISTS "Authenticated users can upload avatars" ON storage.objects;
CREATE POLICY "Authenticated users can upload avatars" ON storage.objects FOR INSERT WITH CHECK (((bucket_id = 'avatars'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "Authenticated users can upload media files" ON storage.objects;
CREATE POLICY "Authenticated users can upload media files" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'media-files'::text) AND ((EXISTS ( SELECT 1
   FROM public.memberships_crmecoup m
  WHERE ((m.user_id = auth.uid()) AND ((storage.foldername(objects.name))[2] = (m.org_id)::text)))) OR public.is_super_admin_crmecoup(auth.uid()))));

DROP POLICY IF EXISTS "Public Access" ON storage.objects;
CREATE POLICY "Public Access" ON storage.objects FOR SELECT USING ((bucket_id = 'avatars'::text));

DROP POLICY IF EXISTS "Public can view media files" ON storage.objects;
CREATE POLICY "Public can view media files" ON storage.objects FOR SELECT USING ((bucket_id = 'media-files'::text));

DROP POLICY IF EXISTS "Users can delete avatars" ON storage.objects;
CREATE POLICY "Users can delete avatars" ON storage.objects FOR DELETE USING (((bucket_id = 'avatars'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "Users can delete media files from their org" ON storage.objects;
CREATE POLICY "Users can delete media files from their org" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'media-files'::text) AND ((EXISTS ( SELECT 1
   FROM public.memberships_crmecoup m
  WHERE ((m.user_id = auth.uid()) AND ((storage.foldername(objects.name))[2] = (m.org_id)::text)))) OR public.is_super_admin_crmecoup(auth.uid()))));

DROP POLICY IF EXISTS "Users can delete their org files" ON storage.objects;
CREATE POLICY "Users can delete their org files" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'knowledge-base-files'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "Users can read their org files" ON storage.objects;
CREATE POLICY "Users can read their org files" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'knowledge-base-files'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "Users can update avatars" ON storage.objects;
CREATE POLICY "Users can update avatars" ON storage.objects FOR UPDATE USING (((bucket_id = 'avatars'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "Users can update media files from their org" ON storage.objects;
CREATE POLICY "Users can update media files from their org" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'media-files'::text) AND ((EXISTS ( SELECT 1
   FROM public.memberships_crmecoup m
  WHERE ((m.user_id = auth.uid()) AND ((storage.foldername(objects.name))[2] = (m.org_id)::text)))) OR public.is_super_admin_crmecoup(auth.uid()))));

DROP POLICY IF EXISTS "Users can upload to their org folder" ON storage.objects;
CREATE POLICY "Users can upload to their org folder" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'knowledge-base-files'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "Users can view media files from their org" ON storage.objects;
CREATE POLICY "Users can view media files from their org" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'media-files'::text) AND ((EXISTS ( SELECT 1
   FROM public.memberships_crmecoup m
  WHERE ((m.user_id = auth.uid()) AND ((storage.foldername(objects.name))[2] = (m.org_id)::text)))) OR public.is_super_admin_crmecoup(auth.uid()))));

DROP POLICY IF EXISTS "Usuários autenticados podem fazer upload de logos" ON storage.objects;
CREATE POLICY "Usuários autenticados podem fazer upload de logos" ON storage.objects FOR INSERT WITH CHECK (((bucket_id = 'company-logos'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "Usuários autenticados podem visualizar logos" ON storage.objects;
CREATE POLICY "Usuários autenticados podem visualizar logos" ON storage.objects FOR SELECT USING ((bucket_id = 'company-logos'::text));

DROP POLICY IF EXISTS "Usuários podem atualizar seus próprios logos" ON storage.objects;
CREATE POLICY "Usuários podem atualizar seus próprios logos" ON storage.objects FOR UPDATE USING (((bucket_id = 'company-logos'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "Usuários podem deletar seus próprios logos" ON storage.objects;
CREATE POLICY "Usuários podem deletar seus próprios logos" ON storage.objects FOR DELETE USING (((bucket_id = 'company-logos'::text) AND (auth.role() = 'authenticated'::text)));

DROP POLICY IF EXISTS "deal_att_delete_org" ON storage.objects;
CREATE POLICY deal_att_delete_org ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'deal-attachments'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "deal_att_read_org" ON storage.objects;
CREATE POLICY deal_att_read_org ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'deal-attachments'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "deal_att_upload_org" ON storage.objects;
CREATE POLICY deal_att_upload_org ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'deal-attachments'::text) AND ((storage.foldername(name))[1] IN ( SELECT (memberships_crmecoup.org_id)::text AS org_id
   FROM public.memberships_crmecoup
  WHERE (memberships_crmecoup.user_id = auth.uid())))));

DROP POLICY IF EXISTS "kyc_docs_delete_deny" ON storage.objects;
CREATE POLICY kyc_docs_delete_deny ON storage.objects FOR DELETE TO authenticated USING ((bucket_id <> 'kyc-docs'::text));

DROP POLICY IF EXISTS "kyc_docs_insert_org_admin" ON storage.objects;
CREATE POLICY kyc_docs_insert_org_admin ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'kyc-docs'::text) AND (EXISTS ( SELECT 1
   FROM public.memberships_crmecoup m
  WHERE ((m.user_id = auth.uid()) AND (m.role = ANY (ARRAY['owner'::text, 'reseller_admin'::text])) AND ((m.org_id)::text = (storage.foldername(objects.name))[1]))))));

DROP POLICY IF EXISTS "kyc_docs_select_deny" ON storage.objects;
CREATE POLICY kyc_docs_select_deny ON storage.objects FOR SELECT TO authenticated USING ((bucket_id <> 'kyc-docs'::text));

DROP POLICY IF EXISTS "kyc_docs_update_deny" ON storage.objects;
CREATE POLICY kyc_docs_update_deny ON storage.objects FOR UPDATE TO authenticated USING ((bucket_id <> 'kyc-docs'::text));

