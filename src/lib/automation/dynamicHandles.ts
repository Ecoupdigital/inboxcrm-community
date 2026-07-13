// Fase 100-05 (F11) + Fase 104-01b/104-02b + Fase 107-02b: FONTE ÚNICA REAL dos handles
// válidos de nós com saídas dinâmicas (switch, randomizer, ai_intent, ai_agent_handoff,
// deal_in_stage, conversation, send_message, send_template).
// `getDynamicHandles` é consumida diretamente pelo BaseNode (fim do recálculo inline, Fase
// 104-01b) e retorna {id,label,color}[] — o mesmo shape que o BaseNode precisa pra desenhar
// os handles e seus tooltips. `getDynamicHandleIds` é o wrapper de compat consumido pelo
// validator (F11: avisa edge com source_handle órfão).
//
// Resoluções de divergência TRAVADAS a favor do comportamento histórico do BaseNode
// (Fase 104-01b, CONTEXT.md §3): randomizer sem paths retorna [] (caller usa fallback
// true/false); deal_in_stage com <=1 handle (stages+default) retorna [] (desliga o
// dinâmico, mesmo comportamento do card antigo).
//
// CONTRATO DE CONVENÇÃO DE HANDLES DO NÓ `conversation` (Fase 104-01b, obrigatório pra
// Onda 4/handleVisuals.ts e Onda 2/send_message):
//   - handle de botão = `button.id` gerado no form, formato `btn_<8 alfanum>`
//     (regex `^btn_[a-z0-9]+$`). O HANDLE É O ID CRU, NUNCA derivado do título.
//   - handle de timeout = literal `'timeout'`.
//   - handle de saída final (sem espera, ou espera resolvida) = literal `'default'`.
// A Onda 2 (buttons[] do send_message) reusa o mesmo prefixo `btn_` — convenção única
// entre os dois nós.

type Config = Record<string, unknown>;

export interface DynamicHandle {
  id: string;
  label: string;
  color: string;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function getDynamicHandles(subtype: string, config: Config): DynamicHandle[] {
  const handles: DynamicHandle[] = [];
  const seen = new Set<string>();
  const push = (h: DynamicHandle) => {
    if (seen.has(h.id)) return;
    seen.add(h.id);
    handles.push(h);
  };

  if (subtype === 'ai_intent') {
    for (const intent of asArray(config.intents)) {
      if (typeof intent === 'string') {
        if (intent) push({ id: intent, label: intent, color: '#3b82f6' });
      } else if (intent && typeof intent === 'object') {
        const rec = intent as Record<string, unknown>;
        const name = rec.name;
        if (typeof name === 'string' && name) {
          const label = typeof rec.label === 'string' && rec.label ? rec.label : name;
          const color = typeof rec.color === 'string' && rec.color ? rec.color : '#3b82f6';
          push({ id: name, label, color });
        }
      }
    }
    const threshold = config.confidence_threshold;
    if (typeof threshold === 'number' && threshold > 0) {
      push({ id: 'low_confidence', label: 'Baixa Confiança', color: '#f59e0b' });
    }
    push({ id: 'outros', label: 'Outros', color: '#6b7280' });
    return handles;
  }

  if (subtype === 'ai_agent_handoff') {
    for (const route of asArray(config.intent_routes)) {
      if (route && typeof route === 'object') {
        const target = (route as Record<string, unknown>).target_agent;
        if (typeof target === 'string' && target) {
          const label = target.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
          push({ id: target, label, color: '#8b5cf6' });
        }
      }
    }
    const defaultAgent = config.default_agent;
    if (typeof defaultAgent === 'string' && defaultAgent && !seen.has(defaultAgent)) {
      push({ id: defaultAgent, label: 'Default Agent', color: '#6b7280' });
    }
    // Handle 'default' SEMPRE presente — é o branch que o executor retorna quando nenhuma
    // rota casa e não há default_agent configurado (o check morto `length===0` do BaseNode
    // antigo NÃO é portado: 'default' já cobre esse caso via dedup por id).
    push({ id: 'default', label: 'Padrão (sem rota)', color: '#6b7280' });
    return handles;
  }

  if (subtype === 'switch') {
    for (const c of asArray(config.cases)) {
      if (c && typeof c === 'object') {
        const handle = (c as Record<string, unknown>).handle;
        if (typeof handle === 'string' && handle) {
          const value = (c as Record<string, unknown>).value;
          push({ id: handle, label: `${value ?? '?'} → ${handle}`, color: '#f59e0b' });
        }
      }
    }
    const defaultHandle = config.default_handle;
    const def = typeof defaultHandle === 'string' && defaultHandle ? defaultHandle : 'default';
    if (!seen.has(def)) push({ id: def, label: 'default', color: '#64748b' });
    return handles;
  }

  if (subtype === 'randomizer') {
    for (const p of asArray(config.paths)) {
      if (p && typeof p === 'object') {
        const handle = (p as Record<string, unknown>).handle;
        if (typeof handle === 'string' && handle) {
          const weight = (p as Record<string, unknown>).weight;
          push({ id: handle, label: `${handle} (${weight ?? 0}%)`, color: '#ec4899' });
        }
      }
    }
    // Sem paths: [] — o caller usa o fallback padrão (true/false pra condition, saída única
    // pro resto). Comportamento travado do BaseNode antigo.
    return handles;
  }

  if (subtype === 'deal_in_stage') {
    for (const st of asArray(config.stages)) {
      if (st && typeof st === 'object') {
        const sid = (st as Record<string, unknown>).stage_id;
        if (typeof sid === 'string' && sid) {
          const name = (st as Record<string, unknown>).stage_name;
          push({ id: sid, label: String(name || sid), color: '#f59e0b' });
        }
      }
    }
    const def = config.default_handle;
    const defId = typeof def === 'string' && def ? def : 'default';
    if (!seen.has(defId)) push({ id: defId, label: 'default', color: '#64748b' });
    // Total (stages+default) <= 1: desliga o dinâmico (comportamento travado do BaseNode
    // antigo). Consequência: o wrapper pro validator (10b) também recebe [] e pula a
    // checagem de edge órfã nesse caso — aceitável, documentado aqui.
    if (handles.length <= 1) return [];
    return handles;
  }

  if (subtype === 'conversation') {
    let hasWait = false;
    for (const step of asArray(config.steps)) {
      if (!step || typeof step !== 'object') continue;
      const s = step as Record<string, unknown>;
      if (s.kind === 'send_text') {
        for (const b of asArray(s.buttons)) {
          if (b && typeof b === 'object') {
            const id = (b as Record<string, unknown>).id;
            if (typeof id === 'string' && id) {
              const title = (b as Record<string, unknown>).title;
              push({ id, label: typeof title === 'string' && title ? title : id, color: '#3b82f6' });
              hasWait = true;
            }
          }
        }
      } else if (s.kind === 'user_input') {
        hasWait = true;
      }
    }
    if (hasWait) push({ id: 'timeout', label: 'Timeout (sem resposta)', color: '#f59e0b' });
    push({ id: 'default', label: 'Próximo passo', color: '#64748b' });
    return handles;
  }

  // Fase 104-02b: send_message com botões de resposta (P0-2). Reusa o mesmo contrato
  // de convenção de handles do conversation (btn_* / 'timeout' / 'default'), mesmo
  // padrão de labels/cores. Sem buttons = [] (saída única, sem dinâmicos).
  if (subtype === 'send_message') {
    for (const b of asArray(config.buttons)) {
      if (!b || typeof b !== 'object') continue;
      const id = (b as Record<string, unknown>).id;
      if (typeof id === 'string' && id) {
        const text = (b as Record<string, unknown>).text;
        push({ id, label: typeof text === 'string' && text ? text : id, color: '#3b82f6' });
      }
    }
    if (handles.length === 0) return [];
    if (config.wait_for_reply !== false) push({ id: 'timeout', label: 'Timeout (sem resposta)', color: '#f59e0b' });
    push({ id: 'default', label: 'Próximo passo', color: '#64748b' });
    return handles;
  }

  // Fase 107-02b: send_template com botões QUICK_REPLY derivados do template (Onda 2 da
  // fase 107). Mesmo contrato de handles do send_message/conversation (btn_* cru /
  // 'timeout' / 'default'). Sem buttons = [] (saída única, sem dinâmicos).
  if (subtype === 'send_template') {
    for (const b of asArray(config.buttons)) {
      if (!b || typeof b !== 'object') continue;
      const id = (b as Record<string, unknown>).id;
      if (typeof id === 'string' && id) {
        const text = (b as Record<string, unknown>).text;
        push({ id, label: typeof text === 'string' && text ? text : id, color: '#3b82f6' });
      }
    }
    if (handles.length === 0) return [];
    if (config.wait_for_reply !== false) push({ id: 'timeout', label: 'Timeout (sem resposta)', color: '#f59e0b' });
    push({ id: 'default', label: 'Próximo passo', color: '#64748b' });
    return handles;
  }

  // Fase 104-05b: for_each (P2-7) — 2 saídas fixas, sempre presentes (não dependem de
  // config): 'loop' (corpo do laço, consumido por forEachBody.ts/validator seção 13) e
  // 'done' (segue após a última iteração). Cores: rosa (advanced, mesma da categoria) e
  // verde (conclusão, mesmo tom do --node-trigger).
  if (subtype === 'for_each') {
    return [
      { id: 'loop', label: 'Para cada item', color: '#ec4899' },
      { id: 'done', label: 'Concluído', color: '#10b981' },
    ];
  }

  return [];
}

/** Wrapper de compat pro validator (F11): projeção exata dos ids de getDynamicHandles. */
export function getDynamicHandleIds(subtype: string, config: Config): string[] {
  return getDynamicHandles(subtype, config).map((h) => h.id);
}
