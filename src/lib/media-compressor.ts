/**
 * media-compressor.ts
 *
 * Client-side media compression antes do upload. Mirror de comportamento WhatsApp app:
 *  - Image: re-encode JPEG quality 0.8 + max 1920px → tipicamente reduz 5-10x
 *  - Audio voice: ja comprimido via opus pelo AudioRecorderBar (no-op aqui)
 *  - Video: nao comprimimos (ffmpeg.wasm = ~30MB no bundle, inviavel). Rejeitamos
 *           >16MB no validateCloudMediaFile com mensagem clara.
 *  - Document: nao comprime (PDFs/docs ja sao compactos)
 *
 * Mantem File.name e detecta auto-rotacao EXIF (imagens iPhone vem rotacionadas
 * pelo header, browser-image-compression aplica antes do re-encode).
 */

import imageCompression from 'browser-image-compression';
import { META_SIZE_LIMITS_BYTES } from './whatsapp-cloud-validation';

export interface CompressionResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  ratio: number; // 0-1 (1 = unchanged, 0.2 = 80% reduzido)
  wasCompressed: boolean;
  skipReason?: string;
}

/**
 * Comprime media file se aplicavel. NUNCA throws — retorna file original em erro
 * + skipReason. Caller decide se prossegue ou bloqueia.
 *
 * Performance: comprimir 5MB JPEG ~ 800ms em mobile, ~200ms desktop. Worker
 * thread interno (browser-image-compression usa Web Worker).
 */
export async function compressMediaFile(file: File): Promise<CompressionResult> {
  const original = file.size;

  // 1) Image: comprimir SEMPRE se > 800KB (abaixo disso re-encode pode aumentar)
  if (file.type.startsWith('image/') && file.type !== 'image/webp') {
    if (file.size < 800 * 1024) {
      return {
        file,
        originalSize: original,
        compressedSize: original,
        ratio: 1,
        wasCompressed: false,
        skipReason: 'imagem ja <800KB, skip compress',
      };
    }
    try {
      const limitMB = META_SIZE_LIMITS_BYTES.image / 1024 / 1024;
      const compressed = await imageCompression(file, {
        maxSizeMB: limitMB * 0.95, // 5% margem pra fugir do edge case
        maxWidthOrHeight: 1920, // WhatsApp app caps em ~1600-2000
        useWebWorker: true,
        initialQuality: 0.82,
        fileType: file.type === 'image/png' ? 'image/jpeg' : file.type, // PNG → JPEG menor
        preserveExif: false, // strip metadata (privacy + bytes)
      });
      // browser-image-compression retorna Blob — re-wrap em File pra preservar nome
      const compressedFile = new File(
        [compressed],
        file.name.replace(/\.png$/i, '.jpg'),
        {
          type: compressed.type,
          lastModified: file.lastModified,
        },
      );
      return {
        file: compressedFile,
        originalSize: original,
        compressedSize: compressedFile.size,
        ratio: compressedFile.size / original,
        wasCompressed: true,
      };
    } catch (err) {
      console.warn('[media-compressor] image compression failed:', err);
      return {
        file,
        originalSize: original,
        compressedSize: original,
        ratio: 1,
        wasCompressed: false,
        skipReason: `compressao falhou: ${(err as Error).message}`,
      };
    }
  }

  // 2) Video: NAO comprime (ffmpeg.wasm overhead inviavel). Caller deve validar
  //    tamanho via validateCloudMediaFile e bloquear se > 16MB.
  if (file.type.startsWith('video/')) {
    return {
      file,
      originalSize: original,
      compressedSize: original,
      ratio: 1,
      wasCompressed: false,
      skipReason: 'video nao comprimido client-side (use video <16MB)',
    };
  }

  // 3) Audio/document/sticker/outros: no-op
  return {
    file,
    originalSize: original,
    compressedSize: original,
    ratio: 1,
    wasCompressed: false,
    skipReason: 'tipo nao requer compressao',
  };
}

/**
 * Formata bytes em string legivel (1.2 MB / 540 KB / 80 B).
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
