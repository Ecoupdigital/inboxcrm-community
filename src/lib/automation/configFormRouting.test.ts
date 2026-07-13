import { describe, it, expect } from 'vitest';
import { resolveConfigFormKind } from './configFormRouting';
import { NODE_CATEGORIES } from './nodeTypes';

describe('resolveConfigFormKind (Fase 104-03c)', () => {
  it('cobre 100% do catálogo real com um kind definido', () => {
    const allItems = NODE_CATEGORIES.flatMap((c) => c.items);
    expect(allItems.length).toBeGreaterThan(60); // 68+ subtypes documentados no research
    for (const item of allItems) {
      const kind = resolveConfigFormKind(item.type, item.subtype);
      expect(kind, `${item.type}/${item.subtype} sem kind`).toBeDefined();
    }
  });

  it('AI vence condition: ai_intent e ai_agent_handoff (node_type condition) roteiam pra ai', () => {
    expect(resolveConfigFormKind('condition', 'ai_intent')).toBe('ai');
    expect(resolveConfigFormKind('condition', 'ai_agent_handoff')).toBe('ai');
  });

  it('AI vence action: ai_chat/ai_knowledge_search/ai_question roteiam pra ai', () => {
    expect(resolveConfigFormKind('action', 'ai_chat')).toBe('ai');
    expect(resolveConfigFormKind('action', 'ai_knowledge_search')).toBe('ai');
    expect(resolveConfigFormKind('action', 'ai_question')).toBe('ai');
  });

  it('advanced vence action: javascript', () => {
    expect(resolveConfigFormKind('action', 'javascript')).toBe('advanced');
  });

  it('conversation tem form próprio (Onda 1), mesmo sendo node_type action', () => {
    expect(resolveConfigFormKind('action', 'conversation')).toBe('conversation');
  });

  it('action padrão', () => {
    expect(resolveConfigFormKind('action', 'send_message')).toBe('action');
  });

  it('trigger', () => {
    expect(resolveConfigFormKind('trigger', 'new_message')).toBe('trigger');
  });

  it('condition padrão', () => {
    expect(resolveConfigFormKind('condition', 'if_else')).toBe('condition');
  });

  it('delay', () => {
    expect(resolveConfigFormKind('delay', 'wait_time')).toBe('delay');
  });

  it('utility (fallback)', () => {
    expect(resolveConfigFormKind('utility', 'note')).toBe('utility');
  });

  it('conversation existe no catálogo real e roteia pra conversation', () => {
    const allItems = NODE_CATEGORIES.flatMap((c) => c.items);
    const conversationItem = allItems.find((i) => i.subtype === 'conversation');
    expect(conversationItem).toBeDefined();
    if (conversationItem) {
      expect(resolveConfigFormKind(conversationItem.type, conversationItem.subtype)).toBe('conversation');
    }
  });
});
