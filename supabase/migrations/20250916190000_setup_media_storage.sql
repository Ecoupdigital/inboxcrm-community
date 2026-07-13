-- Create storage bucket for media files
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'media-files',
  'media-files',
  true,
  10485760, -- 10MB limit
  ARRAY[
    'image/jpeg',
    'image/png', 
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/quicktime',
    'video/x-msvideo',
    'audio/mpeg',
    'audio/wav',
    'audio/ogg',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain'
  ]
) ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Create storage policies for media files
-- Policy for authenticated users to upload files
CREATE POLICY "Authenticated users can upload media files" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'media-files' AND
  -- Check if user belongs to the organization in the path
  EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
    AND (storage.foldername(name))[2] = m.org_id::text
  )
);

-- Policy for authenticated users to view files from their organization
CREATE POLICY "Users can view media files from their org" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'media-files' AND
  EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
    AND (storage.foldername(name))[2] = m.org_id::text
  )
);

-- Policy for public access (needed for WhatsApp to access the files)
CREATE POLICY "Public can view media files" ON storage.objects
FOR SELECT TO public
USING (bucket_id = 'media-files');

-- Policy for authenticated users to update files from their org
CREATE POLICY "Users can update media files from their org" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'media-files' AND
  EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
    AND (storage.foldername(name))[2] = m.org_id::text
  )
);

-- Policy for authenticated users to delete files from their org
CREATE POLICY "Users can delete media files from their org" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'media-files' AND
  EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
    AND (storage.foldername(name))[2] = m.org_id::text
  )
);
