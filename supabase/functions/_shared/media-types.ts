/**
 * Fase 104-06: mapa de media_type -> payload.type aceito pelo gupshup-send.
 *
 * payload.type e validado contra VALID_TYPES (gupshup-send/index.ts:113-116):
 * ['text','image','video','audio','document','sticker','location','quick_reply','list'].
 * 'file' NAO e aceito no payload (400 "Invalid type") — e apenas o formato INTERNO do JSON
 * que o gupshup-send monta pra Gupshup (buildMessageJson case 'document' -> {type:'file'},
 * gupshup-send/index.ts:299-308). Quem CHAMA gupshup-send deve mandar type:'document'.
 */
export function gupshupOutboundType(mediaType?: string | null): string {
  if (!mediaType) return 'text';
  return mediaType;
}
