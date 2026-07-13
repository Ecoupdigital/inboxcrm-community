/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { memo, type ReactNode } from 'react';
import { Handle, Position } from 'reactflow';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { MoreVertical, Trash2, Settings, Plus, Clock, Play, Copy, MessageSquare, HelpCircle, Mic, FileText, StickyNote, StopCircle } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getIcon, getNodeByType } from '@/lib/automation/nodeTypes';
import { getDynamicHandles } from '@/lib/automation/dynamicHandles';
import { categoryColor } from '@/lib/automation/categoryColors';
import { getHandleKind, getHandleColor, getHandleClass } from '@/lib/automation/handleVisuals';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import type { NodeType } from '@/types/automation';
import type { NodeStatistics } from '@/hooks/useNodeStatistics';

interface BaseNodeProps {
  id: string;
  data: {
    label: string;
    nodeType: NodeType;
    nodeSubtype: string;
    icon?: string;
    color?: string;
    config?: Record<string, any>;
    description?: string;
    onEdit?: (nodeId: string) => void;
    onDelete?: (nodeId: string) => void;
    onDuplicate?: (nodeId: string) => void;
    onAddElement?: (nodeId: string, elementType: string, elementSubtype: string, defaultConfig?: Record<string, any>) => void;
    onTest?: (nodeId: string) => void;
    statistics?: NodeStatistics;
  };
  selected?: boolean;
}

// Fase 104-04: helpers de módulo (antes viviam só dentro de renderActionContent, mas
// condition/trigger/utility também precisam truncar texto de usuário).
const truncate = (s: string, n = 50) => (s.length > n ? `${s.substring(0, n)}...` : s);

// Conta chaves de fato preenchidas na config (ignora metadados). Usado pelo fallback
// honesto: um subtype sem renderer dedicado (ex: P2 futuro) mostra "N campo(s) configurado(s)"
// em vez de "não configurada" quando na verdade JÁ tem config.
const configuredKeyCount = (config: Record<string, any>): number =>
  Object.entries(config || {}).filter(
    ([k, v]) => !['type', 'description'].includes(k) && v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)
  ).length;

// Função para renderizar conteúdo interno do nó
function renderNodeContent(nodeType: NodeType, nodeSubtype: string, config: Record<string, any> = {}) {
  switch (nodeType) {
    case 'trigger':
      return renderTriggerContent(nodeSubtype, config);
    case 'condition':
      return renderConditionContent(nodeSubtype, config);
    case 'action':
      return renderActionContent(nodeSubtype, config);
    case 'delay':
      return renderDelayContent(nodeSubtype, config);
    case 'utility':
      return renderUtilityContent(nodeSubtype, config);
    default:
      return null;
  }
}

function renderTriggerContent(subtype: string, config: Record<string, any>) {
  const triggerLabels: Record<string, string> = {
    new_message: 'Mensagem recebida',
    deal_stage_change: 'Mudança de stage',
    deal_outcome: 'Negócio ganho/perdido',
    new_contact: 'Novo contato',
    tag_added: 'Tag adicionada',
    scheduled: 'Agendado',
    webhook: 'Webhook',
  };

  const label = triggerLabels[subtype] || subtype;
  const description = subtype === 'new_message' 
    ? 'Quando uma mensagem é recebida'
    : subtype === 'deal_stage_change'
    ? 'Quando um deal muda de estágio'
    : subtype === 'deal_outcome'
    ? (config.outcome === 'won' ? 'Quando um negócio é ganho'
      : config.outcome === 'lost' ? 'Quando um negócio é perdido'
      : 'Quando um negócio é ganho ou perdido')
    : subtype === 'new_contact'
    ? 'Quando um novo contato é criado'
    : subtype === 'scheduled'
    ? `Executa em: ${config.cron_expression || 'horário específico'}`
    : 'Quando o evento ocorrer';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 p-2 bg-muted/40 border border-border/60 rounded">
        <div className="w-2 h-2 rounded-full bg-success" />
        <span className="text-sm font-medium tracking-tight">{label}</span>
      </div>
      <p className="text-xs text-muted-foreground px-2">{description}</p>
    </div>
  );
}

function renderConditionContent(subtype: string, config: Record<string, any>) {
  const conditions: Array<{ label: string; description: string }> = [];
  const unitPt = (u: string) => (u === 'seconds' ? 'segundos' : u === 'hours' ? 'horas' : u === 'days' ? 'dias' : 'minutos');

  if (subtype === 'business_hours') {
    // Fase 85 Onda 4: lê os campos que o form grava (days_of_week/hour_start) com fallback
    // pros legados — antes o card mostrava eternamente os defaults do catálogo.
    const days = config.days_of_week ?? config.weekdays;
    conditions.push({
      label: `Verifica se a hora atual está dentro dos dias ${Array.isArray(days) ? days.join(', ') : 'úteis'}`,
      description: `${config.hour_start ?? config.start_time ?? '09:00'} - ${config.hour_end ?? config.end_time ?? '18:00'}`,
    });
  } else if (subtype === 'if_else') {
    conditions.push({
      label: `Verifica se ${config.field_path ?? config.field ?? 'campo'} ${config.operator || 'contém'} "${config.value || ''}"`,
      description: 'Condição configurada',
    });
  } else if (subtype === 'text_contains') {
    // Fase 85 Onda 3: keywords pode vir como string (formato que o próprio form salva)
    // ou array. Sem normalizar, string.slice(...).join(...) crashava o canvas inteiro.
    const rawKeywords = config.keywords;
    const keywords: string[] = Array.isArray(rawKeywords)
      ? rawKeywords.map((k) => String(k))
      : typeof rawKeywords === 'string'
        ? rawKeywords.split(',').map((k) => k.trim()).filter(Boolean)
        : [];
    if (keywords.length > 0) {
      conditions.push({
        label: `Verifica se o texto contém: ${keywords.slice(0, 2).join(', ')}${keywords.length > 2 ? '...' : ''}`,
        description: `${keywords.length} palavra(s)-chave`,
      });
    }
  } else if (subtype === 'channel_type') {
    // COND-01/F7: listar canais permitidos (antes caía no fallback "horário comercial").
    const allowed: string[] = Array.isArray(config.allowed_channels) ? config.allowed_channels : [];
    if (allowed.length > 0) {
      conditions.push({
        label: `Canal em: ${allowed.slice(0, 3).join(', ')}${allowed.length > 3 ? '...' : ''}`,
        description: `${allowed.length} canal(is) permitido(s)`,
      });
    }
  } else if (subtype === 'switch') {
    const cases: any[] = Array.isArray(config.cases) ? config.cases : [];
    if (cases.length > 0) {
      conditions.push({ label: `Switch sobre ${config.field || config.switch_field || 'campo'}`, description: `${cases.length} caso(s) + default` });
    }
  } else if (subtype === 'randomizer') {
    const paths: any[] = Array.isArray(config.paths) ? config.paths : [];
    if (paths.length > 0) {
      conditions.push({ label: 'Distribui aleatoriamente (A/B test)', description: paths.map((p) => `${p.handle}: ${p.weight ?? 0}%`).join(' · ') });
    }
  } else if (subtype === 'ai_intent') {
    const intents: any[] = Array.isArray(config.intents) ? config.intents : [];
    if (intents.length > 0) {
      conditions.push({ label: 'Detecta intenção (IA)', description: `${intents.length} intenção(ões)` });
    }
  } else if (subtype === 'ai_agent_handoff') {
    const routes: any[] = Array.isArray(config.intent_routes) ? config.intent_routes : [];
    conditions.push({ label: 'Transfere entre agentes', description: routes.length > 0 ? `${routes.length} rota(s)` : `Estratégia: ${config.handoff_strategy || 'intent'}` });
  } else if (subtype === 'has_tag') {
    const names: string[] = Array.isArray(config.tag_names) ? config.tag_names : [];
    const count = names.length + (Array.isArray(config.tag_ids) ? config.tag_ids.length : 0);
    const modeLabel = config.mode === 'all' ? 'todas' : config.mode === 'none' ? 'nenhuma' : 'qualquer';
    if (count > 0) conditions.push({ label: `Tem tag (${modeLabel}): ${names.slice(0, 2).join(', ')}${count > 2 ? '...' : ''}`, description: `Escopo: ${config.scope || 'contact'} · ${count} tag(s)` });
  } else if (subtype === 'has_open_deal') {
    conditions.push({ label: 'Tem deal em aberto', description: config.pipeline_id ? 'Pipeline específico' : 'Qualquer pipeline' });
  } else if (subtype === 'is_customer') {
    conditions.push({ label: config.outcome === 'lost' ? 'Já perdeu um deal' : 'É cliente (deal ganho)', description: 'Baseado no desfecho dos deals' });
  } else if (subtype === 'contact_age') {
    const op = config.operator === 'less_than' ? 'menos de' : 'mais de';
    conditions.push({ label: `Contato criado há ${op} ${config.amount ?? 0} ${config.unit || 'dias'}`, description: 'Idade do contato' });
  } else if (subtype === 'message_matches_regex') {
    const pat: string = config.pattern || '';
    conditions.push({ label: pat ? `Regex: /${pat.length > 30 ? pat.slice(0, 30) + '...' : pat}/${config.flags || ''}` : 'Regex não configurada', description: `Campo: ${config.field_path || 'message.body'}` });
  } else if (subtype === 'deal_in_stage') {
    const st: any[] = Array.isArray(config.stages) ? config.stages : [];
    if (st.length > 0) conditions.push({ label: `Deal na etapa (${st.length} saída(s))`, description: st.map((s) => s.stage_name || s.stage_id).slice(0, 3).join(', ') });
  } else if (subtype === 'deal_value_threshold') {
    conditions.push({ label: `Valor (${config.agg || 'sum'}) ${config.operator || 'maior_ou_igual'} ${config.value ?? 0}`, description: config.only_open ? 'Somente em aberto' : 'Todos os deals' });
  } else if (subtype === 'days_in_stage') {
    conditions.push({ label: `Parado na etapa > ${config.amount ?? 0} ${config.unit || 'dias'}`, description: config.only_open === false ? 'Todos os deals' : 'Somente em aberto' });
  } else if (subtype === 'days_since_last_deal') {
    conditions.push({ label: `Sem novo deal há > ${config.amount ?? 0} ${config.unit || 'dias'}`, description: 'Baseado no último deal criado' });
  } else if (subtype === 'tag_added_recently') {
    conditions.push({ label: `Tag "${config.tag_name || ''}" nos últimos ${config.amount ?? 0} ${config.unit || 'dias'}`, description: config.tag_name ? 'Janela de recência' : 'Tag não configurada' });
  } else if (subtype === 'tag_count') {
    conditions.push({ label: `Qtd. de tags ${config.operator || 'maior_ou_igual'} ${config.count ?? 0}`, description: 'Contagem de tags do contato' });
  } else if (subtype === 'sla_waiting') {
    conditions.push({ label: `SLA 1a resposta > ${config.amount ?? 15} ${unitPt(config.unit)}`, description: 'Sim = SLA estourado (cliente aguardando)' });
  } else if (subtype === 'conversation_idle') {
    conditions.push({ label: `Conversa parada > ${config.amount ?? 24} ${unitPt(config.unit)}`, description: 'Sim = sem novas mensagens no periodo' });
  } else if (subtype === 'unread_aging') {
    conditions.push({ label: `Nao-lida > ${config.amount ?? 30} ${unitPt(config.unit)}`, description: 'Sim = conversa aberta sem leitura' });
  } else if (subtype === 'is_returning_contact') {
    conditions.push({ label: `Retorno se conversas > ${config.threshold ?? 1}`, description: 'Sim = retornando; Nao = primeira vez' });
  } else if (subtype === 'has_open_task') {
    conditions.push({ label: 'Tem tarefa aberta', description: config.include_activities ? 'Tarefas + atividades pendentes' : 'Tarefas pendentes' });
  } else if (subtype === 'message_count') {
    const dir = config.only_inbound ? 'recebidas' : 'todas';
    const win = config.window_minutes ? ` / ${config.window_minutes} min` : '';
    conditions.push({ label: `Mensagens >= ${config.min_count ?? 0} (${dir})`, description: `Contagem da conversa${win}` });
  } else if (subtype === 'unanswered_streak') {
    conditions.push({ label: `Sem resposta: ${config.min_streak ?? 0}x seguidas`, description: 'Recebidas consecutivas sem envio' });
  } else if (subtype === 'delivery_failing') {
    conditions.push({ label: 'Ultima mensagem enviada falhou', description: 'Status da ultima out = failed' });
  } else if (subtype === 'replied_to_template') {
    conditions.push({ label: 'Respondeu a template', description: `Inbound apos template (${config.within_hours ?? 24}h)` });
  } else if (subtype === 'frequency_cap') {
    conditions.push({ label: `Cap: > ${config.max_runs ?? 1} em ${config.window_minutes ?? 1440} min`, description: 'Anti-spam por contato' });
  } else if (subtype === 'in_active_campaign') {
    conditions.push({ label: 'Em campanha ativa', description: 'Contato com mensagem de campanha em andamento/agendada' });
  } else if (subtype === 'date_blocklist') {
    const dates: string[] = Array.isArray(config.dates) ? config.dates : [];
    conditions.push({ label: dates.length > 0 ? `Data na lista (${dates.length})` : 'Lista de datas não configurada', description: config.recurring !== false ? 'Recorrente (ignora ano)' : 'Datas exatas' });
  } else if (subtype === 'date_field_proximity') {
    conditions.push({ label: `Data em ${config.field_path || config.field || 'campo'} a ± ${config.days ?? 0} dias`, description: config.recurring ? 'Recorrente (aniversário)' : 'Data exata (vencimento)' });
  } else if (subtype === 'assignee_role') {
    const roles: string[] = Array.isArray(config.roles) ? config.roles : [];
    conditions.push({ label: roles.length > 0 ? `Cargo do responsável em: ${roles.slice(0, 2).join(', ')}${roles.length > 2 ? '...' : ''}` : 'Cargos não configurados', description: `Escopo: ${config.scope || 'conversation'}` });
  } else if (subtype === 'assignee_load') {
    conditions.push({ label: `Carga do responsável ${config.operator || 'greater_than'} ${config.threshold ?? 5}`, description: 'Conversas abertas atribuídas' });
  }

  if (conditions.length === 0) {
    // Fallback honesto: se a config TEM campos preenchidos mas nenhum branch acima
    // soube resumir (subtype sem renderer dedicado, ex: P2 futuro), não minta "não configurada".
    const n = configuredKeyCount(config);
    if (n > 0) {
      const label = getNodeByType('condition', subtype)?.label ?? subtype;
      conditions.push({ label, description: `${n} campo(s) configurado(s)` });
    } else {
      conditions.push({
        label: 'Condição não configurada',
        description: 'Configure este nó para definir a ramificação',
      });
    }
  }

  return (
    <div className="space-y-2">
      {conditions.map((condition, index) => (
        <div key={index} className="p-2 bg-muted/40 border border-border/60 rounded">
          <p className="text-xs font-medium tracking-tight">{condition.label}</p>
          <p className="text-xs text-muted-foreground mt-1">{condition.description}</p>
        </div>
      ))}
    </div>
  );
}

function renderActionContent(subtype: string, config: Record<string, any>) {
  const actions: Array<{ type: string; content: string; delay?: string; extra?: ReactNode }> = [];

  // Fase 104-01b/104-04: card do bloco composto `conversation` — lista de steps numerados
  // em vez do grid genérico de ações (o resumo por step precisa de layout próprio), com
  // ícone por kind (padrão de leitura rápida, sem virar N cards separados).
  if (subtype === 'conversation') {
    const steps: any[] = Array.isArray(config.steps) ? config.steps : [];
    if (steps.length === 0) {
      return <p className="text-xs text-muted-foreground">Conversa não configurada</p>;
    }
    const KIND_LABEL: Record<string, string> = {
      send_text: 'Mensagem',
      user_input: 'Entrada do usuário',
      delay: 'Aguardar',
      send_audio: 'Áudio',
      send_file: 'Arquivo',
    };
    const KIND_ICON: Record<string, typeof MessageSquare> = {
      send_text: MessageSquare,
      user_input: HelpCircle,
      delay: Clock,
      send_audio: Mic,
      send_file: FileText,
    };
    const resumoDoStep = (s: any): string => {
      if (s?.kind === 'send_text') {
        const text = String(s.text || '');
        const buttons = Array.isArray(s.buttons) ? s.buttons.length : 0;
        return `: "${truncate(text, 30)}"${buttons ? ` [${buttons} botão(ões)]` : ''}`;
      }
      if (s?.kind === 'user_input') return ` → {{variables.${s.save_to || 'resposta'}}}`;
      if (s?.kind === 'delay') return ` ${s.seconds || 0}s`;
      if (s?.kind === 'send_file') return `: ${truncate(s.filename || String(s.media_url || ''), 30)}`;
      return '';
    };
    const visible = steps.slice(0, 5);
    const extra = steps.length - visible.length;
    return (
      <div className="p-2 bg-muted/40 border border-border/60 rounded space-y-1.5">
        {visible.map((s, i) => {
          const StepIcon = KIND_ICON[s?.kind] ?? HelpCircle;
          return (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="font-mono text-muted-foreground">{i + 1}.</span>
              <StepIcon className="w-3 h-3 shrink-0 text-muted-foreground" />
              <span className="truncate">
                {KIND_LABEL[s?.kind] ?? s?.kind}
                {resumoDoStep(s)}
              </span>
            </div>
          );
        })}
        {extra > 0 && <p className="text-xs text-muted-foreground">+{extra} passo(s)</p>}
      </div>
    );
  }

  if (subtype === 'send_message') {
    // MSG-02: form grava message_template; nó nasce com template=''. Espelha executor (index.ts:1623).
    const template = config.message_template || config.template || '';
    actions.push({ type: 'Mensagem de texto', content: template ? truncate(template) : 'Mensagem não configurada' });
    // Fase 104-04: pills de botões (antes só a contagem em texto). Chave real do texto
    // do botão é `text` (conferido em ActionConfigForm.tsx, editor de botões do send_message).
    const btns: Array<{ id?: string; text?: string }> = Array.isArray(config.buttons) ? config.buttons : [];
    if (btns.length > 0) {
      actions.push({
        type: `Botões (${btns.length})`,
        content: '',
        extra: (
          <div className="flex flex-wrap gap-1 mt-1 px-2">
            {btns.slice(0, 3).map((b, i) => (
              <span key={b.id ?? i} className="text-[10px] px-1.5 py-0.5 rounded border border-border/60 bg-muted/60 font-mono truncate max-w-[120px]">
                {String(b.text ?? b.id ?? `botão ${i + 1}`)}
              </span>
            ))}
          </div>
        ),
      });
    }
  } else if (subtype === 'send_message_media') {
    // MSG-02: mídia não entrava na função -> sempre "Ação não configurada".
    const url = config.media_url || '';
    const caption = config.message_template || config.template || '';
    actions.push({
      type: 'Enviar mídia',
      content: url ? `${config.media_type || 'mídia'}${caption ? `: ${truncate(caption, 30)}` : ''}` : 'Mídia não configurada',
    });
  } else if (subtype === 'send_template') {
    // F5/S1: template_config => Oficial; template_id sem config => Gupshup; nenhum => neutro.
    const isCloud = !!config.template_config;
    const hasGupshup = !isCloud && !!config.template_id;
    const tmpl = config.template_name || config.template_id || 'template não configurado';
    const n = isCloud
      ? Object.keys((config.template_config?.mapping?.body as Record<string, unknown>) || {}).length
      : (config.variables ? Object.keys(config.variables).length : 0);
    const type = isCloud ? 'Enviar Template (Oficial)' : hasGupshup ? 'Enviar Template (Gupshup)' : 'Enviar Template';
    actions.push({ type, content: `${tmpl}${n > 0 ? ` (${n} var.)` : ''}` });
    // Fase 107-02d: pills dos botões QUICK_REPLY derivados do template (mesmo padrão do send_message acima).
    const stBtns: Array<{ id?: string; text?: string }> = Array.isArray(config.buttons) ? config.buttons : [];
    if (stBtns.length > 0) {
      actions.push({
        type: `Botões (${stBtns.length})`,
        content: '',
        extra: (
          <div className="flex flex-wrap gap-1 mt-1 px-2">
            {stBtns.slice(0, 3).map((b, i) => (
              <span key={b.id ?? i} className="text-[10px] px-1.5 py-0.5 rounded border border-border/60 bg-muted/60 font-mono truncate max-w-[120px]">
                {String(b.text ?? b.id ?? `botão ${i + 1}`)}
              </span>
            ))}
            {stBtns.length > 3 && <span className="text-[10px] text-muted-foreground">+{stBtns.length - 3}</span>}
          </div>
        ),
      });
    }
  } else if (subtype === 'add_tag' || subtype === 'remove_tag') {
    const verb = subtype === 'add_tag' ? 'Adicionar tag' : 'Remover tag';
    const tag = config.tag_name || '';
    const target = config.target_type === 'deal' ? 'deal' : 'contato';
    actions.push({ type: verb, content: tag ? `${tag} (${target})` : 'Tag não configurada' });
  } else if (subtype === 'webhook_http' || subtype === 'api_request') {
    const method = String(config.method || 'POST').toUpperCase();
    const url = config.url || '';
    actions.push({
      type: subtype === 'api_request' ? 'Requisição API' : 'Webhook HTTP',
      content: url ? `${method} ${truncate(url, 40)}` : 'URL não configurada',
    });
  } else if (subtype === 'ai_chat') {
    const agent = config.agent_name || '';
    actions.push({ type: 'Agente IA', content: agent ? `Agente: ${agent}` : 'Agente não selecionado' });
  } else if (subtype === 'ai_knowledge_search') {
    actions.push({ type: 'Busca na base', content: `Consulta: ${config.query_field || 'message.body'}` });
  } else if (subtype === 'ai_question') {
    const q = config.question_text || '';
    actions.push({ type: 'Pergunta IA', content: q ? truncate(q) : 'Pergunta não configurada' });
  } else if (subtype === 'create_deal') {
    const title = config.title || config.title_template || '';
    actions.push({ type: 'Criar deal', content: title ? truncate(title) : 'Título não configurado' });
  } else if (subtype === 'move_deal') {
    actions.push({ type: 'Mover deal', content: `Deal: ${config.deal_id_field || 'deal.id'}` });
  } else if (subtype === 'set_deal_outcome') {
    // Fase 104-05b (P2-9)
    const outcome = config.outcome || 'won';
    const label = outcome === 'won' ? 'Ganho' : outcome === 'lost' ? `Perdido${config.loss_reason ? `: ${config.loss_reason}` : ''}` : 'Reaberto';
    actions.push({ type: 'Ganhar/Perder negócio', content: label });
  } else if (subtype === 'add_deal_product') {
    const product = config.product_sku || config.product_name || '';
    const qty = config.quantity && String(config.quantity) !== '1' ? ` x${config.quantity}` : '';
    actions.push({ type: 'Adicionar produto', content: product ? `${product}${qty}` : 'Produto não configurado' });
  } else if (subtype === 'remove_deal_product') {
    const product = config.product_sku || config.product_name || '';
    actions.push({ type: 'Remover produto', content: product || 'Produto não configurado' });
  } else if (subtype === 'set_deal_adjustments') {
    const parts: string[] = [];
    if (config.discount) parts.push(`desc ${config.discount}`);
    if (config.addition) parts.push(`acres ${config.addition}`);
    if (config.freight) parts.push(`frete ${config.freight}`);
    actions.push({ type: 'Ajustes do negócio', content: parts.length > 0 ? parts.join(' | ') : 'Nenhum ajuste configurado' });
  } else if (subtype === 'create_contact') {
    actions.push({ type: 'Criar/atualizar contato', content: `Casar por ${config.match_by || 'phone'}` });
  } else if (subtype === 'update_contact') {
    const n = config.updates ? Object.keys(config.updates).length : 0;
    actions.push({ type: 'Atualizar contato', content: n > 0 ? `${n} campo(s)` : 'Atualização não configurada' });
  } else if (subtype === 'update_custom_field') {
    const field = config.field_name || '';
    const target = config.target_type === 'deal' ? 'deal' : 'contato';
    actions.push({ type: 'Campo personalizado', content: field ? `${field} (${target})` : 'Campo não configurado' });
  } else if (subtype === 'assign_user') {
    const target = config.target_type === 'contact' ? 'contato' : 'deal';
    actions.push({ type: 'Atribuir usuário', content: config.user_id ? `${target} -> usuário` : `Atribuir ${target}` });
  } else if (subtype === 'start_campaign') {
    actions.push({ type: 'Iniciar campanha', content: config.campaign_id ? 'Campanha selecionada' : 'Campanha não selecionada' });
  } else if (subtype === 'create_activity') {
    const at = config.activity_type || 'task';
    const title = config.title || '';
    actions.push({ type: 'Criar atividade', content: title ? `${at}: ${truncate(title, 30)}` : at });
  } else if (subtype === 'field_operations') {
    const n = Array.isArray(config.operations) ? config.operations.length : 0;
    actions.push({ type: 'Operações de campos', content: `${n} operação(ões)` });
  } else if (subtype === 'javascript') {
    actions.push({ type: 'JavaScript', content: `Salva em: ${config.save_result_to || 'js_result'}` });
  } else if (subtype === 'for_each') {
    // Fase 104-05b (P2-7): handles loop/done vêm de getDynamicHandles (fonte única);
    // aqui só o resumo textual do card.
    const src = config.source ? truncate(String(config.source), 30) : 'fonte não configurada';
    actions.push({ type: 'Loop (para cada)', content: `${src} · máx ${config.max_iterations ?? 100}` });
  } else if (subtype === 'delay') {
    actions.push({ type: 'Atraso de tempo', content: `Atraso de ${config.duration || 0} ${config.unit || 'segundos'}` });
  }

  if (config.delay_after && config.delay_after > 0) {
    actions.push({ type: 'Atraso de tempo', content: `Atraso de ${config.delay_after} segundos`, delay: `${config.delay_after}s` });
  }
  if (actions.length === 0) {
    // Fallback honesto: subtype sem branch dedicado acima (ex: P2 futuro sem renderer)
    // mostra a contagem real de campos preenchidos em vez de mentir "não configurada".
    const n = configuredKeyCount(config);
    if (n > 0) {
      const label = getNodeByType('action', subtype)?.label ?? subtype;
      actions.push({ type: label, content: `${n} campo(s) configurado(s)` });
    } else {
      actions.push({ type: 'Ação', content: 'Ação não configurada' });
    }
  }

  return (
    <div className="space-y-2">
      {actions.map((action, index) => (
        <div key={index} className="flex items-start gap-2 p-2 bg-muted/40 border border-border/60 rounded">
          {action.type === 'Atraso de tempo' && <Clock className="w-3 h-3 mt-0.5 text-muted-foreground" />}
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium tracking-tight">{action.type}</p>
            {action.content && <p className="text-xs text-muted-foreground mt-1">{action.content}</p>}
            {action.extra}
          </div>
        </div>
      ))}
    </div>
  );
}

function renderDelayContent(subtype: string, config: Record<string, any>) {
  // ENG-05/F8: ler chaves reais (duration_unit, não unit) e ramificar por subtype.
  const unitLabel = (u: string): string =>
    u === 'seconds' ? 'segundos' : u === 'minutes' ? 'minutos' : u === 'hours' ? 'horas' : u === 'days' ? 'dias' : (u || 'minutos');

  let title = 'Atraso';
  let detail = 'Espera configurada';
  if (subtype === 'wait_time') {
    title = `Aguarda ${config.duration_value ?? 0} ${unitLabel(config.duration_unit)}`;
    detail = 'Período fixo de espera';
  } else if (subtype === 'wait_random') {
    title = `Aguarda entre ${config.min_value ?? 0} e ${config.max_value ?? 0} ${unitLabel(config.duration_unit)}`;
    detail = 'Tempo aleatório';
  } else if (subtype === 'wait_until_time') {
    const date = config.target_date ? ` ${config.target_date}` : '';
    title = `Aguarda até ${config.target_time || '09:00'}${date}`;
    detail = `Timezone: ${config.timezone || 'fuso da org'}`;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 p-2 bg-muted/40 border border-border/60 rounded">
        <Clock className="w-3 h-3 text-muted-foreground" />
        <div className="flex-1">
          <p className="text-xs font-medium tracking-tight">{title}</p>
          <p className="text-xs text-muted-foreground mt-1">{detail}</p>
        </div>
      </div>
    </div>
  );
}

// Fase 104-04: note/stop caíam no fallback genérico "Clique para adicionar uma ação:",
// errado para utility (não recebem ação nenhuma via AddElementDialog). Corpo próprio.
function renderUtilityContent(subtype: string, config: Record<string, any>) {
  if (subtype === 'note') {
    const text = String(config.note ?? config.text ?? '');
    return (
      <div className="flex items-start gap-2 p-2 bg-muted/40 border border-border/60 rounded">
        <StickyNote className="w-3 h-3 mt-0.5 shrink-0 text-muted-foreground" />
        <p className="text-xs text-muted-foreground">{text ? truncate(text, 80) : 'Nota vazia'}</p>
      </div>
    );
  }
  if (subtype === 'stop') {
    return (
      <div className="flex items-center gap-2 p-2 bg-muted/40 border border-border/60 rounded">
        <StopCircle className="w-3 h-3 shrink-0 text-muted-foreground" />
        <div className="flex-1">
          <p className="text-xs font-medium tracking-tight">Encerra o fluxo aqui</p>
          <p className="text-xs text-muted-foreground mt-1">Execução termina com status completed</p>
        </div>
      </div>
    );
  }
  return null;
}

function BaseNode({ id, data, selected }: BaseNodeProps) {
  const catalogItem = getNodeByType(data.nodeType, data.nodeSubtype);
  const Icon = data.icon ? getIcon(data.icon) : catalogItem?.icon ? getIcon(catalogItem.icon) : null;
  const description = data.description || catalogItem?.description || '';

  // Fase 104-04: identidade visual por categoria (chip do ícone + acento do card).
  // catalogItem.category é a fonte de verdade — data.color é legado do catálogo antigo.
  const accent = (alpha?: number) =>
    categoryColor(catalogItem?.category, { alpha, nodeType: data.nodeType });

  const handleEdit = () => {
    data.onEdit?.(id);
  };

  const handleDelete = () => {
    data.onDelete?.(id);
  };

  const handleDuplicate = () => {
    data.onDuplicate?.(id);
  };

  const handleAddElement = () => {
    // O diálogo será gerenciado pelo componente pai
    data.onAddElement?.(id, data.nodeType, '', {});
  };

  const handleTest = () => {
    data.onTest?.(id);
  };

  // Determinar handles baseado no tipo de nó
  const showTopHandle = data.nodeType !== 'trigger';
  const showBottomHandle = data.nodeType !== 'utility' || data.nodeSubtype !== 'stop';
  const isCondition = data.nodeType === 'condition';

  // Fase 104-01b: handles dinamicos vem da FONTE UNICA (dynamicHandles.ts). [] = fallback
  // padrao (true/false pra condition, saida unica pro resto) — mesmo comportamento do
  // calculo inline antigo (removido nesta fase).
  const dynamicHandles = getDynamicHandles(data.nodeSubtype, (data.config || {}) as Record<string, unknown>);
  const needsDynamicHandles = dynamicHandles.length > 0;

  // Renderizar conteúdo interno
  const nodeContent = renderNodeContent(data.nodeType, data.nodeSubtype, data.config || {});

  // Estatísticas
  const stats = data.statistics || { successes: 0, alerts: 0, errors: 0, total: 0 };
  // Fase 104-04: rodapé zerado fica esmaecido (sem layout shift — mesmos elementos, só opacity).
  const noRuns = stats.total === 0 && stats.successes === 0 && stats.alerts === 0 && stats.errors === 0;

  // Texto de transição
  const transitionText = data.nodeType === 'trigger' 
    ? 'Quando o evento ocorrer, então'
    : data.nodeType === 'condition'
    ? dynamicHandles.length > 0 
      ? 'Quando todas as condições forem verdadeiras'
      : 'Todas as condições forem verdadeiras'
    : '';

  return (
    <Card
      variant="hud"
      className={`
        group relative min-w-[350px] max-w-[400px] transition-all cursor-pointer
        ${selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-background border-primary/60' : ''}
      `}
      style={{
        borderTopWidth: 2,
        borderTopColor: accent(),
        pointerEvents: 'auto',
      }}
      onClick={handleEdit}
    >
      {/* Handle de entrada (top) */}
      {showTopHandle && (
        <Handle
          type="target"
          position={Position.Top}
          style={{ zIndex: 50 }}
        />
      )}

      {/* Header */}
      <div className="p-4 border-b border-border/60 bg-muted/30">
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            {Icon && (
              <div
                className="p-2 rounded flex-shrink-0 border"
                style={{ backgroundColor: accent(0.12), borderColor: accent(0.25), color: accent() }}
              >
                <Icon className="w-5 h-5" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-sm truncate tracking-tight">{data.label}</h3>
              {description && (
                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                  {description}
                </p>
              )}
            </div>
          </div>

          {/* Menu de ações */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 flex-shrink-0"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={handleTest}>
                <Play className="mr-2 h-4 w-4" />
                Testar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleEdit}>
                <Settings className="mr-2 h-4 w-4" />
                Configurar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDuplicate}>
                <Copy className="mr-2 h-4 w-4" />
                Duplicar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleDelete} className="text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />
                Excluir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Conteúdo interno */}
      <div className="p-4">
        {nodeContent ? (
          <div className="space-y-2">
            {nodeContent}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Clique para adicionar uma {data.nodeType === 'trigger' ? 'gatilho' : data.nodeType === 'condition' ? 'condição' : 'ação'}:
          </p>
        )}

        {/* Botão para adicionar elementos */}
        {(data.nodeType === 'trigger' || data.nodeType === 'condition' || data.nodeType === 'action') && (
          <Button
            variant="outline"
            size="sm"
            className="w-full mt-3"
            onClick={(e) => {
              e.stopPropagation();
              handleAddElement();
            }}
          >
            <Plus className="h-3 w-3 mr-2" />
            Adicionar {data.nodeType === 'trigger' ? 'gatilho' : data.nodeType === 'condition' ? 'condição' : 'ação'}
          </Button>
        )}
      </div>

      {/* Texto de transição */}
      {transitionText && (
        <div className="px-4 pb-2">
          <p className="text-xs text-muted-foreground text-center">{transitionText}</p>
        </div>
      )}

      {/* Rodapé com estatísticas */}
      <div className="px-4 py-2 border-t border-border/60 bg-muted/20 flex items-center justify-between text-xs font-mono tabular-nums">
        <div className={`flex items-center gap-4 ${noRuns ? 'opacity-50' : ''}`}>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1 cursor-default">
                <span className="text-muted-foreground">ok</span>
                <span className="font-semibold text-success">{stats.successes}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">Sucessos</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1 cursor-default">
                <span className="text-muted-foreground">warn</span>
                <span className="font-semibold text-warning">{stats.alerts}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">Alertas</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1 cursor-default">
                <span className="text-muted-foreground">err</span>
                <span className="font-semibold text-destructive">{stats.errors}</span>
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom">Erros</TooltipContent>
          </Tooltip>
        </div>
        {stats.total > 0 && <span className="text-muted-foreground">{stats.total} exec</span>}
      </div>

      {/* Handle de saída (bottom) */}
      {showBottomHandle && (
        <>
          {needsDynamicHandles && dynamicHandles.length > 0 ? (
            <div className="relative">
              {dynamicHandles.map((handle, index) => {
                const total = dynamicHandles.length;
                const leftPosition = ((index + 1) * 100) / (total + 1);
                const kind = getHandleKind(handle.id);

                return (
                  <div key={handle.id} className="relative">
                    <Handle
                      type="source"
                      position={Position.Bottom}
                      id={handle.id}
                      className={getHandleClass(kind)}
                      style={{
                        left: `${leftPosition}%`,
                      }}
                    />
                    <div
                      className={`absolute transition-opacity pointer-events-none text-[10px] font-mono bg-card border border-border text-foreground px-2 py-1 rounded whitespace-nowrap z-50 ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                      style={{
                        left: `${leftPosition}%`,
                        transform: 'translateX(-50%)',
                        bottom: '-28px',
                      }}
                    >
                      <span
                        className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                        style={{ backgroundColor: getHandleColor(kind) }}
                      />
                      {handle.label}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : isCondition ? (
            <>
              <Handle
                type="source"
                position={Position.Bottom}
                id="true"
                className={`${getHandleClass('positive')} !left-[25%] !z-50`}
                style={{ zIndex: 50 }}
              />
              <div
                className={`absolute transition-opacity pointer-events-none text-[10px] font-mono bg-card border border-border text-foreground px-2 py-1 rounded whitespace-nowrap z-50 ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                style={{ left: '25%', transform: 'translateX(-50%)', bottom: '-28px' }}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                  style={{ backgroundColor: getHandleColor('positive') }}
                />
                Sim
              </div>
              <Handle
                type="source"
                position={Position.Bottom}
                id="false"
                className={`${getHandleClass('negative')} !left-[75%] !z-50`}
                style={{ zIndex: 50 }}
              />
              <div
                className={`absolute transition-opacity pointer-events-none text-[10px] font-mono bg-card border border-border text-foreground px-2 py-1 rounded whitespace-nowrap z-50 ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                style={{ left: '75%', transform: 'translateX(-50%)', bottom: '-28px' }}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle"
                  style={{ backgroundColor: getHandleColor('negative') }}
                />
                Não
              </div>
            </>
          ) : (
            <Handle
              type="source"
              position={Position.Bottom}
              style={{ zIndex: 50 }}
            />
          )}
        </>
      )}
    </Card>
  );
}

export default memo(BaseNode);
