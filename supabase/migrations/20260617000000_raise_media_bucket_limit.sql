-- ECO-120: aumentar limite de upload de arquivos no inbox.
-- O bucket `media-files` estava em 10MB (20250916190000_setup_media_storage.sql),
-- menor que o do proprio WhatsApp. Sobe para 100MB (maximo de documento do
-- WhatsApp / Meta Cloud API), alinhado ao INBOX_FILE_OPTIONS.maxSizeMB do frontend
-- e ao MAX_FILE_SIZE de ChatInput.
--
-- ATENCAO: o limite efetivo tambem depende do "Global file size limit" do projeto
-- (Dashboard Supabase -> Storage -> Settings). Esse teto global precisa ser >= 100MB
-- para o file_size_limit do bucket valer; nao da pra setar via migration.
--
-- A whitelist de MIME tambem foi completada para cobrir todos os tipos aceitos
-- pelo inbox (faltavam audio/webm, video/webm, text/csv, ms-excel e xlsx),
-- mantendo os formatos de video inbound ja existentes (quicktime, x-msvideo).

UPDATE storage.buckets
SET
  file_size_limit = 104857600, -- 100MB
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'audio/mpeg',
    'audio/ogg',
    'audio/wav',
    'audio/webm',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-msvideo',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv'
  ]
WHERE id = 'media-files';
