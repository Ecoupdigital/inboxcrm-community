export type CloudMediaType = 'image' | 'video' | 'audio' | 'document' | 'sticker';

/**
 * Limites de tamanho da Meta para envio via link publico (media_url).
 * Source: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media
 */
export const META_SIZE_LIMITS_BYTES: Record<CloudMediaType, number> = {
  image: 5 * 1024 * 1024,       // 5 MB (Meta oficial, alinhado com gupshup-send OPT-1)
  video: 16 * 1024 * 1024,      // 16 MB (Meta oficial Cloud API — NAO 100MB)
  audio: 16 * 1024 * 1024,      // 16 MB
  document: 100 * 1024 * 1024,  // 100 MB
  sticker: 500 * 1024,          // 500 KB (animated) / 100 KB ideal static webp
};

/**
 * Whitelist de mime types aceitos pela Meta por tipo.
 * Source: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media#supported-media-types
 */
export const META_MIME_WHITELIST: Record<CloudMediaType, string[]> = {
  image: ['image/jpeg', 'image/png'],
  video: ['video/mp4', 'video/3gpp'],
  audio: ['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg'],
  document: [
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
  ],
  sticker: ['image/webp'],
};

/**
 * Mapeia mime do file pro media type da Cloud API.
 * Retorna null se nao for um tipo enviavel via Cloud.
 *
 * Nota: image/webp prioriza 'image' (sticker so e detectado se nome do arquivo
 * indicar — sticker explicito e enviado por outro fluxo, nao usado aqui).
 */
export function inferCloudMediaType(mime: string): CloudMediaType | null {
  if (!mime) return null;
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') return 'image';
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'video/mp4' || mime === 'video/3gpp' || mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('application/') || mime === 'text/plain') return 'document';
  return null;
}

export interface CloudMediaValidationResult {
  valid: boolean;
  error?: string;
  mediaType?: CloudMediaType;
}

/**
 * Valida se um File pode ser enviado pelo canal whatsapp_cloud.
 * Checa mime type contra whitelist Meta e tamanho contra limite por tipo.
 * NAO faz upload — apenas valida.
 */
export function validateCloudMediaFile(file: File): CloudMediaValidationResult {
  const mediaType = inferCloudMediaType(file.type);
  if (!mediaType) {
    return {
      valid: false,
      error: `Tipo de arquivo nao suportado pelo WhatsApp oficial: ${file.type || 'desconhecido'}`,
    };
  }

  const whitelist = META_MIME_WHITELIST[mediaType];
  if (!whitelist.includes(file.type)) {
    return {
      valid: false,
      error: `Mime type ${file.type} nao aceito pelo WhatsApp oficial para ${mediaType}. Aceitos: ${whitelist.join(', ')}`,
    };
  }

  const limitBytes = META_SIZE_LIMITS_BYTES[mediaType];
  if (file.size > limitBytes) {
    const limitMB = Math.round(limitBytes / (1024 * 1024));
    const fileMB = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `Arquivo excede ${limitMB}MB (limite ${mediaType} WhatsApp oficial). Tamanho atual: ${fileMB}MB.`,
    };
  }

  return { valid: true, mediaType };
}
