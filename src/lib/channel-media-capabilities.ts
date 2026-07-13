// src/lib/channel-media-capabilities.ts
// ECO-124: fonte única de "o que cada canal aceita de mídia" para envio de templates
// em SESSÃO (dentro da janela 24h). Consolida os limites/whitelist Meta que estavam
// duplicados em whatsapp-cloud-validation.ts e dentro da edge gupshup-send (havia drift
// real: audio/opus só existia no Gupshup).
//
// Janela de 24h NÃO é validada aqui: a autoridade é o backend (whatsapp-cloud-send /
// gupshup-send retornam OUT_OF_WINDOW_USE_TEMPLATE). No front isso é só hint de UX.

import { META_SIZE_LIMITS_BYTES, META_MIME_WHITELIST } from './whatsapp-cloud-validation';

export type TemplateMediaType = 'image' | 'video' | 'audio' | 'document';
export type ChannelKind = 'uazapi' | 'whatsapp_cloud' | 'whatsapp_gupshup' | 'ig';

export interface ChannelLike {
  type?: string | null;
  provider?: string | null;
}

const MB = 1024 * 1024;
const TEMPLATE_TYPES: TemplateMediaType[] = ['image', 'video', 'audio', 'document'];

// Limites Meta (WhatsApp oficial / Gupshup BSP), reusando a fonte única.
const META_LIMITS: Record<TemplateMediaType, number> = {
  image: META_SIZE_LIMITS_BYTES.image,
  video: META_SIZE_LIMITS_BYTES.video,
  audio: META_SIZE_LIMITS_BYTES.audio,
  document: META_SIZE_LIMITS_BYTES.document,
};

// Instagram Messaging API (Meta). Decisão ECO-124-B: IG aceita imagem/vídeo/áudio/PDF;
// validamos TAMANHO, não tipo. Tetos oficiais do IG.
const IG_LIMITS: Record<TemplateMediaType, number> = {
  image: 8 * MB,
  video: 25 * MB,
  audio: 25 * MB,
  document: 25 * MB,
};

// UazAPI é permissivo; teto alinhado ao INBOX_FILE_OPTIONS (100MB).
const UAZAPI_LIMITS: Record<TemplateMediaType, number> = {
  image: 100 * MB,
  video: 100 * MB,
  audio: 100 * MB,
  document: 100 * MB,
};

function metaWhitelist(extraAudio: string[] = []): Record<TemplateMediaType, string[]> {
  return {
    image: META_MIME_WHITELIST.image,
    video: META_MIME_WHITELIST.video,
    audio: [...META_MIME_WHITELIST.audio, ...extraAudio],
    document: META_MIME_WHITELIST.document,
  };
}

export interface ChannelMediaCapability {
  kind: ChannelKind;
  allowedTypes: TemplateMediaType[];
  sizeLimitBytes: Record<TemplateMediaType, number>;
  /** null = sem restrição de MIME (valida só tamanho/tipo) */
  mimeWhitelist: Record<TemplateMediaType, string[]> | null;
  /** tipos que carregam a legenda (content do template) JUNTO da mídia neste canal */
  captionTypes: TemplateMediaType[];
}

export function resolveChannelKind(channel?: ChannelLike | null): ChannelKind | null {
  if (!channel) return null;
  if (channel.type === 'whatsapp_cloud') return 'whatsapp_cloud';
  if (channel.type === 'whatsapp_gupshup') return 'whatsapp_gupshup';
  if (channel.provider === 'UazAPI') return 'uazapi';
  if (channel.provider === 'Meta Business') return 'ig';
  return null;
}

export function getChannelMediaCapability(channel?: ChannelLike | null): ChannelMediaCapability | null {
  const kind = resolveChannelKind(channel);
  if (!kind) return null;
  switch (kind) {
    case 'whatsapp_cloud':
      return {
        kind,
        allowedTypes: TEMPLATE_TYPES,
        sizeLimitBytes: META_LIMITS,
        mimeWhitelist: metaWhitelist(),
        captionTypes: ['image', 'video', 'document'], // áudio no WhatsApp não tem caption
      };
    case 'whatsapp_gupshup':
      return {
        kind,
        allowedTypes: TEMPLATE_TYPES,
        sizeLimitBytes: META_LIMITS,
        mimeWhitelist: metaWhitelist(['audio/opus']),
        captionTypes: ['image', 'video', 'document'],
      };
    case 'uazapi':
      return {
        kind,
        allowedTypes: TEMPLATE_TYPES,
        sizeLimitBytes: UAZAPI_LIMITS,
        mimeWhitelist: null,
        captionTypes: ['image', 'video', 'document'],
      };
    case 'ig':
      // instagram-send envia o texto como mensagem SEPARADA, então qualquer tipo "aceita" legenda.
      return {
        kind,
        allowedTypes: TEMPLATE_TYPES,
        sizeLimitBytes: IG_LIMITS,
        mimeWhitelist: null,
        captionTypes: TEMPLATE_TYPES,
      };
  }
}

export interface TemplateMediaInfo {
  type: TemplateMediaType;
  mime: string;
  size?: number | null;
}

export interface MediaCapabilityCheck {
  ok: boolean;
  reason?: string;
}

const TYPE_LABEL: Record<TemplateMediaType, string> = {
  image: 'imagem',
  video: 'vídeo',
  audio: 'áudio',
  document: 'documento',
};

/**
 * Valida se a mídia do template pode ser enviada pelo canal da conversa.
 * Cobre tipo, MIME (quando o canal restringe) e tamanho. NÃO valida janela 24h
 * (autoridade do backend).
 */
export function validateTemplateMediaForChannel(
  media: TemplateMediaInfo,
  channel?: ChannelLike | null,
): MediaCapabilityCheck {
  const cap = getChannelMediaCapability(channel);
  if (!cap) return { ok: false, reason: 'O canal desta conversa não tem rota para envio de mídia.' };

  if (!cap.allowedTypes.includes(media.type)) {
    return { ok: false, reason: `Este canal não aceita ${TYPE_LABEL[media.type]}.` };
  }

  if (cap.mimeWhitelist && media.mime) {
    const wl = cap.mimeWhitelist[media.type];
    if (wl && !wl.includes(media.mime)) {
      return { ok: false, reason: `Formato ${media.mime} não é aceito para ${TYPE_LABEL[media.type]} neste canal.` };
    }
  }

  const limit = cap.sizeLimitBytes[media.type];
  if (typeof media.size === 'number' && media.size > limit) {
    const limitMB = Math.round(limit / MB);
    const fileMB = (media.size / MB).toFixed(1);
    return { ok: false, reason: `Arquivo de ${fileMB}MB excede o limite de ${limitMB}MB para ${TYPE_LABEL[media.type]} neste canal.` };
  }

  return { ok: true };
}

/** O canal carrega a legenda junto da mídia para este tipo? (false = áudio no WhatsApp) */
export function channelSupportsCaption(type: TemplateMediaType, channel?: ChannelLike | null): boolean {
  const cap = getChannelMediaCapability(channel);
  return cap ? cap.captionTypes.includes(type) : false;
}

export function canonicalMediaTypeFromMime(mime: string): TemplateMediaType {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

// Deriva o path do objeto no bucket `media-files` a partir da URL pública gravada.
// Usado para (a) gerar signed URL no envio e (b) remover o objeto no cleanup de órfãos.
const PUBLIC_MARKER = '/storage/v1/object/public/media-files/';
export function extractMediaFilesPath(publicUrl: string | null | undefined): string | null {
  if (!publicUrl) return null;
  const idx = publicUrl.indexOf(PUBLIC_MARKER);
  if (idx === -1) return null;
  const raw = publicUrl.slice(idx + PUBLIC_MARKER.length).split('?')[0];
  try {
    const path = decodeURIComponent(raw);
    if (!path || path.includes('..') || path.includes('//')) return null;
    return path;
  } catch {
    return null;
  }
}
