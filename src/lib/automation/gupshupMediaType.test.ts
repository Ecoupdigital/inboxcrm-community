import { describe, it, expect } from 'vitest';
import { gupshupOutboundType } from '../../../supabase/functions/_shared/media-types.ts';

// Fase 104-06 (A2): red-green do fix "documento por automacao/IA em canal Gupshup manda
// type:'file' e e rejeitado". VALID_TYPES real do gupshup-send/index.ts:113-116 (payload.type):
const GUPSHUP_VALID_TYPES = [
  'text', 'image', 'video', 'audio', 'document',
  'sticker', 'location', 'quick_reply', 'list',
];

describe('Fase 104-06: gupshupOutboundType', () => {
  it('document -> "document" (o FIX; gupshup-send rejeita "file" no payload)', () => {
    expect(gupshupOutboundType('document')).toBe('document');
  });

  it('undefined/null -> "text"', () => {
    expect(gupshupOutboundType(undefined)).toBe('text');
    expect(gupshupOutboundType(null)).toBe('text');
  });

  it('image/video/audio/sticker passam cru', () => {
    expect(gupshupOutboundType('image')).toBe('image');
    expect(gupshupOutboundType('video')).toBe('video');
    expect(gupshupOutboundType('audio')).toBe('audio');
    expect(gupshupOutboundType('sticker')).toBe('sticker');
  });

  it('todo retorno com input de midia pertence ao VALID_TYPES real do gupshup-send', () => {
    const inputs = ['image', 'video', 'audio', 'document', 'sticker'];
    for (const input of inputs) {
      expect(GUPSHUP_VALID_TYPES).toContain(gupshupOutboundType(input));
    }
  });
});
