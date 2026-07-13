import type { AutomationNode, AutomationEdge, Automation } from '@/types/automation';
import { detectCycle } from './graph-cycles';
import { getDynamicHandleIds } from './dynamicHandles';
import { collectForEachBodyNodeIds, isForbiddenInLoopBody } from './forEachBody';

/**
 * Fase 74-04: campos obrigatórios por subtype para o LINT pré-ativação.
 * Derivado do que o EXECUTOR realmente precisa (não do schema permissivo do 74-01,
 * que é `.passthrough()` + `.optional()` para backward-compat). Cada entrada é uma
 * lista de grupos OR: o nó é válido se, para cada grupo, ao menos um campo está preenchido.
 */
const REQUIRED_FIELDS_BY_SUBTYPE: Record<string, string[][]> = {
  // Fase 85 Onda 7: canal removido do grupo — o executor ignora config.channel (resolve pela
  // conversa do contato), então exigi-lo era um falso obrigatório.
  send_message: [['message_template', 'template', 'message']],
  send_message_media: [['media_url', 'media']],
  // Fase 88: template aprovado exige canal Gupshup + template selecionado
  send_template: [['template_id'], ['channel_id']],
  webhook_http: [['url']],
  api_request: [['url']],
  if_else: [['field_path', 'field'], ['operator']],
  text_contains: [['keywords']],
  switch: [['cases']],
  // Fase 85 Onda 7: cobre falsos-negativos (nós que quebram em runtime sem o campo)
  create_deal: [['pipeline_id'], ['stage_id', 'stage']],
  update_custom_field: [['field_name']],
  start_campaign: [['campaign_id']],
  javascript: [['code']],
  wait_until_time: [['target_time', 'time']],
  channel_type: [['allowed_channels']],
  randomizer: [['paths']],
  // Fase 85 Onda 3: o form grava tag_name (não tag_id) e é o que o executor lê.
  // O lint pedia tag_id/tag_ids/tag → toda automação com tag era impossível de ativar.
  add_tag: [['tag_name', 'tag_id', 'tag_ids', 'tag']],
  remove_tag: [['tag_name', 'tag_id', 'tag_ids', 'tag']],
  move_deal: [['stage_id', 'target_stage_id', 'stage']],
  // Fase 85 Onda 2: o executor aceita user_id (fixo) OU user_id_field (caminho no contexto), e
  // NÃO lê assignee_id. Antes o lint exigia user_id/assignee_id → bloqueava o modo dinâmico.
  assign_user: [['user_id', 'user_id_field']],
  // Fase 84-03: upsert precisa de ao menos uma chave de match (telefone ou email)
  create_contact: [['phone_template', 'email_template']],
  // Fase 101-01: has_open_deal/is_customer usam defaults (não exigem config); estas 3 exigem.
  has_tag: [['tag_names', 'tag_ids']],
  contact_age: [['amount']],
  message_matches_regex: [['pattern']],
  // Fase 101-02b: deal_in_stage é multi-branch — sem etapas selecionadas não há pra onde rotear.
  deal_in_stage: [['stages']],
  // Fase 104: bloco composto sem steps é um nó inerte (nunca envia/pausa nada).
  conversation: [['steps']],
  // Fase 104-05b (P2-9/P2-7): sem outcome/produto/ajuste/fonte o nó não faz nada.
  set_deal_outcome: [['outcome']],
  add_deal_product: [['product_name', 'product_sku']],
  remove_deal_product: [['product_name', 'product_sku']],
  set_deal_adjustments: [['discount', 'addition', 'freight']],
  for_each: [['source']],
};

// Fase 104: subtypes que PAUSAM a execução (slot único de pausa). Consumido pela secao 12
// (fan-out paralelo). Nota: a regra do for_each (Onda 5) NAO consome este Set —
// ela re-declara a propria lista como pura em _logic.ts (zero-import, nao pode importar daqui).
// Ao mudar a lista aqui, manter as duas em sincronia.
export const PAUSABLE_SUBTYPES = new Set<string>(['wait_time', 'wait_random', 'wait_until_time', 'ai_question', 'conversation']);

function isFilled(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export interface ValidationError {
  type: 'error' | 'warning';
  message: string;
  nodeId?: string;
  edgeId?: string;
}

export interface AutomationValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
}

/**
 * Valida uma automação antes de ativar
 */
export function validateAutomation(
  automation: Automation,
  nodes: AutomationNode[],
  edges: AutomationEdge[]
): AutomationValidationResult {
  const errors: ValidationError[] = [];
  const warnings: ValidationError[] = [];

  // 1. Verificar se há pelo menos um trigger node
  const triggerNodes = nodes.filter(n => n.node_type === 'trigger');
  if (triggerNodes.length === 0) {
    errors.push({
      type: 'error',
      message: 'A automação deve ter pelo menos um nó de gatilho.',
    });
  }

  // 2. Verificar se todos os nodes têm configuração válida
  for (const node of nodes) {
    // Verificar se o node tem label
    if (!node.label || node.label.trim() === '') {
      warnings.push({
        type: 'warning',
        message: `Nó "${node.node_subtype}" não tem nome definido.`,
        nodeId: node.id,
      });
    }

    // Verificar se o node tem config (pode ser objeto vazio, mas deve existir)
    if (!node.config || typeof node.config !== 'object') {
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}" não tem configuração válida.`,
        nodeId: node.id,
      });
    }

    // Validações específicas por tipo de node
    if (node.node_type === 'trigger') {
      // Trigger deve ter trigger_type configurado
      if (!automation.trigger_type) {
        errors.push({
          type: 'error',
          message: `Gatilho "${node.label || node.node_subtype}" não tem tipo definido.`,
          nodeId: node.id,
        });
      }
    }

    if (node.node_type === 'condition') {
      // Condições devem ter pelo menos um campo configurado
      const configKeys = Object.keys(node.config || {});
      if (configKeys.length === 0) {
        warnings.push({
          type: 'warning',
          message: `Condição "${node.label || node.node_subtype}" não tem critérios definidos.`,
          nodeId: node.id,
        });
      }
    }

    if (node.node_type === 'action') {
      // Ações devem ter configuração válida
      const configKeys = Object.keys(node.config || {});
      if (configKeys.length === 0) {
        warnings.push({
          type: 'warning',
          message: `Ação "${node.label || node.node_subtype}" não tem configuração definida.`,
          nodeId: node.id,
        });
      }
    }
  }

  // 3. Verificar se há caminhos sem saída (dead ends)
  // Um node que não é stop e não tem edges de saída é um dead end
  for (const node of nodes) {
    // Fase 85 Onda 7: note também é terminal (informativo) — não avisar "sem saída".
    const isTerminalUtility =
      node.node_type === 'utility' && (node.node_subtype === 'stop' || node.node_subtype === 'note');
    const hasOutgoingEdges = edges.some(e => e.source_node_id === node.id);

    if (!isTerminalUtility && !hasOutgoingEdges && node.node_type !== 'trigger') {
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}" não tem conexões de saída. A automação pode parar aqui.`,
        nodeId: node.id,
      });
    }
  }

  // 4. Verificar se há nodes desconectados (sem conexões de entrada ou saída)
  for (const node of nodes) {
    const hasIncomingEdges = edges.some(e => e.target_node_id === node.id);
    const hasOutgoingEdges = edges.some(e => e.source_node_id === node.id);
    const isTrigger = node.node_type === 'trigger';

    // Trigger não precisa de entrada, mas outros nodes sim
    if (!isTrigger && !hasIncomingEdges && !hasOutgoingEdges) {
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}" está desconectado do fluxo.`,
        nodeId: node.id,
      });
    }
  }

  // 5. Fase 100-05 (F10): ciclo real no grafo — reusa o helper DFS de ENG-02 (Onda 4,
  // 100-04), fonte única compartilhada com o guard runtime do executor. Substitui a
  // heurística antiga (count>5 de saídas), que dava falso-positivo em switch/randomizer
  // com muitos casos legítimos (sem ciclo) e falso-negativo em ciclos com poucos edges.
  const cycle = detectCycle(nodes, edges);
  if (cycle.hasCycle) {
    const cycleNode = nodes.find((n) => n.id === cycle.cycleNodeId);
    warnings.push({
      type: 'warning',
      message: `Ciclo detectado no fluxo (nó ${cycleNode?.label || cycleNode?.node_subtype || cycle.cycleNodeId} → ... → ${cycleNode?.label || cycleNode?.node_subtype || cycle.cycleNodeId}). Adicione um wait ou quebre o laço.`,
      nodeId: cycle.cycleNodeId,
    });
  }

  // 6. Verificar se edges conectam nodes válidos
  for (const edge of edges) {
    const sourceNode = nodes.find(n => n.id === edge.source_node_id);
    const targetNode = nodes.find(n => n.id === edge.target_node_id);

    if (!sourceNode) {
      errors.push({
        type: 'error',
        message: `Conexão referencia um nó de origem inexistente.`,
        edgeId: edge.id,
      });
    }

    if (!targetNode) {
      errors.push({
        type: 'error',
        message: `Conexão referencia um nó de destino inexistente.`,
        edgeId: edge.id,
      });
    }

    // Verificar se não está conectando um trigger a outro trigger
    if (sourceNode?.node_type === 'trigger' && targetNode?.node_type === 'trigger') {
      warnings.push({
        type: 'warning',
        message: `Conexão entre dois gatilhos não é permitida.`,
        edgeId: edge.id,
      });
    }
  }

  // 7. Verificar se há múltiplos triggers (pode ser válido, mas avisar)
  if (triggerNodes.length > 1) {
    warnings.push({
      type: 'warning',
      message: `A automação tem ${triggerNodes.length} gatilhos. Certifique-se de que isso é intencional.`,
    });
  }

  // 8. Verificar se o nome da automação está definido
  if (!automation.name || automation.name.trim() === '') {
    errors.push({
      type: 'error',
      message: 'A automação deve ter um nome.',
    });
  }

  // 9. Fase 74-04: config obrigatório por subtype (ERROR — bloqueia ativação).
  for (const node of nodes) {
    const groups = REQUIRED_FIELDS_BY_SUBTYPE[node.node_subtype];
    if (!groups) continue;
    const cfg = (node.config || {}) as unknown as Record<string, unknown>;
    for (const group of groups) {
      const satisfied = group.some((field) => isFilled(cfg[field]));
      if (!satisfied) {
        errors.push({
          type: 'error',
          message: `Nó "${node.label || node.node_subtype}" (${node.node_subtype}): campo obrigatório "${group.join(' ou ')}" faltando.`,
          nodeId: node.id,
        });
      }
    }
  }

  // 10. Fase 74-04: branch de condição sem edge de saída (WARNING — fluxo para).
  // Fase 101-01: Set autoritativo e COMPLETO de todos os subtypes booleanos true/false
  // da fase inteira (existentes + Ondas 1-5). Substitui a cadeia `||` anterior. As Ondas
  // 2-5 NÃO editam este Set (só O2b/O5b tocam DYNAMIC_HANDLE_SUBTYPES, seção 10b, pros
  // seus nós multi-branch).
  const BOOLEAN_BRANCH_SUBTYPES = new Set<string>([
    // existentes
    'if_else', 'text_contains', 'business_hours', 'channel_type',
    // O1
    'has_tag', 'has_open_deal', 'is_customer', 'contact_age', 'message_matches_regex',
    // O2 (deal_in_stage e multi-branch, vai em DYNAMIC_HANDLE_SUBTYPES, NAO aqui)
    'deal_value_threshold', 'days_in_stage', 'days_since_last_deal', 'tag_added_recently', 'tag_count',
    // O3
    'sla_waiting', 'conversation_idle', 'unread_aging', 'is_returning_contact', 'has_open_task',
    // O4
    'message_count', 'unanswered_streak', 'delivery_failing', 'replied_to_template', 'frequency_cap', 'in_active_campaign',
    // O5
    'date_blocklist', 'date_field_proximity', 'assignee_role', 'assignee_load',
  ]);
  for (const node of nodes) {
    if (node.node_type !== 'condition') continue;
    const outHandles = edges
      .filter((e) => e.source_node_id === node.id)
      .map((e) => (e.source_handle || '').toLowerCase());

    if (BOOLEAN_BRANCH_SUBTYPES.has(node.node_subtype)) {
      for (const branch of ['true', 'false']) {
        if (!outHandles.includes(branch)) {
          warnings.push({
            type: 'warning',
            message: `Nó "${node.label || node.node_subtype}": ramo '${branch}' sem conexão (a automação para nesse caminho).`,
            nodeId: node.id,
          });
        }
      }
    } else if (node.node_subtype === 'switch') {
      const cases = Array.isArray((node.config as unknown as Record<string, unknown>)?.cases)
        ? ((node.config as unknown as Record<string, unknown>).cases as Array<Record<string, unknown>>)
        : [];
      cases.forEach((c, i) => {
        // Fase 85 Onda 7: o executor roteia pelo 'handle' do case (não pelo 'value').
        const handle = String(c.handle ?? c.value ?? c.id ?? i).toLowerCase();
        if (!outHandles.includes(handle)) {
          warnings.push({
            type: 'warning',
            message: `Nó "${node.label || node.node_subtype}": caso '${c.label ?? c.value ?? handle}' sem conexão.`,
            nodeId: node.id,
          });
        }
      });
      // Fase 85 Onda 7: o ramo padrão é config.default_handle (default 'default'), não literal fixo.
      const defaultHandle = String(
        (node.config as unknown as Record<string, unknown>)?.default_handle || 'default'
      ).toLowerCase();
      if (!outHandles.includes(defaultHandle)) {
        warnings.push({
          type: 'warning',
          message: `Nó "${node.label || node.node_subtype}": ramo padrão ('${defaultHandle}') sem conexão.`,
          nodeId: node.id,
        });
      }
    }
  }

  // 10b. Fase 100-05 (F11): edge com source_handle ÓRFÃO em nós de handle dinâmico —
  // caso/rota removido do config (ex: apagaram um case do switch) mas a conexão no
  // canvas ainda existe, apontando pra um handle que não existe mais. Reusa
  // getDynamicHandleIds (fonte única, espelha BaseNode.tsx) pra saber quais handles
  // são válidos hoje.
  // Fase 104-01b: 'conversation' entra — a checagem 10b passa a avisar edge orfa de
  // botao removido (mesma semantica dos demais subtypes de handle dinamico).
  // Fase 104-02b: 'send_message' entra (botoes de resposta rapida) — mesma semantica.
  // Fase 104-05b: 'for_each' entra — 2 handles fixos (loop/done) sempre válidos (não
  // dependem de config), então a checagem 10b nunca acusa órfão nele (aceitável: o handle
  // 'loop' faltando é coberto pelo warning próprio da seção 13, e 'done' é opcional).
  // Fase 107-02b: 'send_template' entra (botões QUICK_REPLY do template), mesma semântica.
  const DYNAMIC_HANDLE_SUBTYPES = new Set(['switch', 'randomizer', 'ai_intent', 'ai_agent_handoff', 'deal_in_stage', 'conversation', 'send_message', 'for_each', 'send_template']);
  for (const node of nodes) {
    if (!DYNAMIC_HANDLE_SUBTYPES.has(node.node_subtype)) continue;
    const valid = new Set(getDynamicHandleIds(node.node_subtype, (node.config || {}) as unknown as Record<string, unknown>));
    if (valid.size === 0) continue;
    for (const edge of edges) {
      if (edge.source_node_id !== node.id) continue;
      const handle = edge.source_handle || '';
      if (!handle || handle === 'true' || handle === 'false') continue;
      if (valid.has(handle)) continue;
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}": conexão parte de uma saída inexistente ('${handle}') — caso/rota removido. Reconecte ou remova.`,
        nodeId: node.id,
        edgeId: edge.id,
      });
    }
  }

  // 10c. Fase 104-02b + Fase 107-02b: send_message/send_template com botões e "Aguardar
  // resposta" desligado nunca roteia por handle de botão (o executor envia e segue direto
  // pra 'default') — avisar se há edge conectada num handle de botão nesse caso.
  for (const node of nodes) {
    if (node.node_subtype !== 'send_message' && node.node_subtype !== 'send_template') continue;
    const cfg = (node.config || {}) as unknown as Record<string, unknown>;
    const btns = Array.isArray(cfg.buttons) ? (cfg.buttons as Array<Record<string, unknown>>) : [];
    if (btns.length === 0 || cfg.wait_for_reply !== false) continue;
    const btnIds = new Set(btns.map((b) => String(b?.id || '')).filter(Boolean));
    for (const edge of edges) {
      if (edge.source_node_id === node.id && edge.source_handle && btnIds.has(edge.source_handle)) {
        warnings.push({
          type: 'warning',
          message: `Nó "${node.label || (node.node_subtype === 'send_template' ? 'Enviar Template' : 'Enviar Mensagem')}": branches de botão só são seguidos com "Aguardar resposta" ligado. Ligue a espera ou remova as conexões dos botões.`,
          nodeId: node.id,
        });
        break;
      }
    }
  }

  // 11. Fase 85 Onda 7: gatilhos webhook/scheduled/manual NÃO trazem contato no contexto.
  // Nós que dependem de contato quebram em runtime — avisa se não há Criar/Atualizar Contato no fluxo.
  const triggerSubs = triggerNodes.map((n) => n.node_subtype);
  const noContactTrigger =
    triggerSubs.length > 0 &&
    triggerSubs.every((s) => ['webhook', 'scheduled', 'manual'].includes(s));
  if (noContactTrigger && !nodes.some((n) => n.node_subtype === 'create_contact')) {
    const CONTACT_DEPENDENT = new Set([
      'update_contact', 'send_message', 'send_message_media', 'send_template', 'add_tag', 'remove_tag', 'ai_question', 'conversation',
    ]);
    for (const node of nodes) {
      if (!CONTACT_DEPENDENT.has(node.node_subtype)) continue;
      // send_message*/send_template com destinatário explícito não dependem do contato do contexto.
      if (node.node_subtype === 'send_message' || node.node_subtype === 'send_message_media' || node.node_subtype === 'send_template') {
        const cfg = (node.config || {}) as unknown as Record<string, unknown>;
        const ids = cfg.contact_ids;
        if (Array.isArray(ids) && ids.length > 0) continue;
      }
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}" precisa de um contato, mas o gatilho (${triggerSubs.join('/')}) não fornece. Adicione "Criar/Atualizar Contato" antes dele.`,
        nodeId: node.id,
      });
    }
  }

  // 12. Fase 100-04 ENG-01 (Opção B): fan-out → 2+ waits/nós pausáveis paralelos NÃO é
  //     suportado (estado de pausa é slot único; branches se sobrescrevem). Bloquear.
  //     Fase 104: PAUSABLE_SUBTYPES passa a incluir ai_question/conversation — endurece a
  //     validação de fluxos existentes com fan-out paralelo de perguntas (bug real já hoje,
  //     a pausa sempre foi slot único; o validator so passa a acusar agora).
  const outAdj = new Map<string, string[]>();
  for (const e of edges) { if (!outAdj.has(e.source_node_id)) outAdj.set(e.source_node_id, []); outAdj.get(e.source_node_id)!.push(e.target_node_id); }
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  // Fase 104-02b + Fase 107-02b: send_message/send_template só pausam (slot único) com
  // buttons preenchidos E wait_for_reply !== false — não entram em PAUSABLE_SUBTYPES (Set
  // estático, não é config-aware) porque sem buttons eles nunca pausam. Helper local checa
  // o Set primeiro e cobre o caso config-aware por cima.
  const nodeIsPausable = (n: (typeof nodes)[number]): boolean => {
    if (PAUSABLE_SUBTYPES.has(n.node_subtype)) return true;
    if (n.node_subtype === 'send_message' || n.node_subtype === 'send_template') {
      const cfg = (n.config || {}) as unknown as Record<string, unknown>;
      return Array.isArray(cfg.buttons) && (cfg.buttons as unknown[]).length > 0 && cfg.wait_for_reply !== false;
    }
    return false;
  };
  const branchHasWait = (startId: string): boolean => {
    const seen = new Set<string>(); const st = [startId];
    while (st.length) {
      const id = st.pop()!; if (seen.has(id)) continue; seen.add(id);
      const n = nodeById.get(id);
      if (n && nodeIsPausable(n)) return true;
      for (const t of outAdj.get(id) || []) st.push(t);
    }
    return false;
  };
  for (const [srcId, targets] of outAdj.entries()) {
    const uniqueTargets = Array.from(new Set(targets));
    if (uniqueTargets.length < 2) continue;
    const branchesWithWait = uniqueTargets.filter((t) => branchHasWait(t)).length;
    if (branchesWithWait >= 2) {
      const src = nodeById.get(srcId);
      errors.push({ type: 'error', message: `Nó "${src?.label || src?.node_subtype || srcId}" ramifica em ${branchesWithWait} caminhos paralelos que contêm espera ou nó pausável (delay, pergunta, conversa). O motor só retoma um deles — remova o paralelismo ou deixe a espera num único ramo.`, nodeId: srcId });
    }
  }
  // (o `seen` torna `branchHasWait` seguro mesmo com ciclo; a detecção de ciclo do validator é F10/Onda 5.)

  // 13. Fase 104-05b: corpo do for_each não pode conter nó pausável (pausa é slot único,
  // sem estado de iteração) nem outro for_each (explosão de node_executions). ERROR bloqueante,
  // paridade com o guard runtime do executor (executeForEach). Lista própria em forEachBody.ts
  // (espelho zero-import do _logic.ts; NÃO consome PAUSABLE_SUBTYPES da seção 12 de propósito:
  // a seção 13 = semântica do nodeIsPausable da O2, incl. send_message config-aware
  // (buttons.length > 0 && wait_for_reply !== false), MAIS for_each aninhado. Mudou o
  // nodeIsPausable? Sincronizar forEachBody.ts + _logic.ts do executor).
  for (const node of nodes) {
    if (node.node_subtype !== 'for_each') continue;
    const bodyIds = collectForEachBodyNodeIds(node.id, edges);
    for (const bn of nodes) {
      if (!bodyIds.has(bn.id)) continue;
      if (isForbiddenInLoopBody(bn.node_subtype, (bn.config || {}) as unknown as Record<string, unknown>)) {
        errors.push({ type: 'error', message: `Nó "${bn.label || bn.node_subtype}" não é permitido dentro do loop "${node.label || 'for_each'}" (esperas, pergunta IA, conversa, mensagem com botões aguardando resposta e loops aninhados não têm estado de iteração).`, nodeId: bn.id });
      }
    }
    if (!edges.some((e) => e.source_node_id === node.id && e.source_handle === 'loop')) {
      warnings.push({ type: 'warning', message: `Loop "${node.label || 'for_each'}" sem ramo "Para cada item" conectado (corpo vazio).`, nodeId: node.id });
    }
  }

  // 14. Fase 107 O3: ciclo potencial trigger <-> acao sobre a MESMA entidade. A acao dispara
  // de novo o proprio gatilho da automacao (nao existe guard sistemico cross-execucao; decisao
  // travada CONTEXT 107 §5.3). WARNING, nao ERROR: filtros do gatilho ou frequency cap
  // (once_per_contact/cooldown, flag automation_frequency_cap) quebram o ciclo legitimamente.
  const SELF_RETRIGGER_PAIRS: Array<{ trigger: string; action: string }> = [
    { trigger: 'deal_outcome', action: 'set_deal_outcome' },
    { trigger: 'deal_stage_change', action: 'move_deal' },
  ];
  for (const pair of SELF_RETRIGGER_PAIRS) {
    if (!triggerSubs.includes(pair.trigger)) continue;
    for (const node of nodes) {
      if (node.node_subtype !== pair.action) continue;
      warnings.push({
        type: 'warning',
        message: `Nó "${node.label || node.node_subtype}" altera o mesmo campo que dispara o gatilho (${pair.trigger}): a automação pode re-disparar a si mesma em cadeia. Garanta que os filtros do gatilho excluem o resultado desta ação, ou ative o limite de frequência (1x por contato / cooldown).`,
        nodeId: node.id,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

