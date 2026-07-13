// src/lib/file-validation.ts

export interface FileValidationOptions {
  maxSizeMB: number;
  allowedTypes: string[];       // MIME types: 'image/png', 'image/jpeg', etc.
  allowedExtensions: string[];  // '.png', '.jpg', etc.
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

// Inbox: media files (images, audio, video, documents)
// Teto 100MB alinhado ao maximo de documento do WhatsApp (e ao MAX_FILE_SIZE
// de ChatInput). A validacao fina por tipo de canal oficial (image 5MB,
// video/audio 16MB, document 100MB) acontece downstream via validateCloudMediaFile.
// O bucket Supabase `media-files` precisa do mesmo teto — ver migration
// 20260617000000_raise_media_bucket_limit.sql.
export const INBOX_FILE_OPTIONS: FileValidationOptions = {
  maxSizeMB: 100,
  allowedTypes: [
    'image/jpeg', 'image/png', 'image/gif', 'image/webp',
    'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm',
    'video/mp4', 'video/webm',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv',
  ],
  allowedExtensions: [
    '.jpg', '.jpeg', '.png', '.gif', '.webp',
    '.mp3', '.ogg', '.wav', '.webm',
    '.mp4',
    '.pdf', '.doc', '.docx', '.xls', '.xlsx',
    '.txt', '.csv',
  ],
};

// KnowledgeBase: documents only
export const KNOWLEDGE_BASE_FILE_OPTIONS: FileValidationOptions = {
  maxSizeMB: 25,
  allowedTypes: [
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  allowedExtensions: ['.pdf', '.txt', '.md', '.csv', '.doc', '.docx'],
};

export function validateFileUpload(
  file: File,
  options: FileValidationOptions
): FileValidationResult {
  // 1. Check size
  const maxBytes = options.maxSizeMB * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `Arquivo muito grande (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximo: ${options.maxSizeMB}MB`,
    };
  }

  // 2. Check MIME type
  if (file.type && !options.allowedTypes.includes(file.type)) {
    return {
      valid: false,
      error: `Tipo de arquivo nao permitido: ${file.type}. Tipos aceitos: ${options.allowedExtensions.join(', ')}`,
    };
  }

  // 3. Check extension
  const ext = '.' + file.name.split('.').pop()?.toLowerCase();
  if (!options.allowedExtensions.includes(ext)) {
    return {
      valid: false,
      error: `Extensao nao permitida: ${ext}. Extensoes aceitas: ${options.allowedExtensions.join(', ')}`,
    };
  }

  return { valid: true };
}
