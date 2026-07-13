import type { AutomationExportData } from '@/lib/automation/importExport';
import type { AutomationNode, AutomationEdge } from '@/types/automation';

export interface AutomationTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  data: AutomationExportData;
}

const now = '2026-01-01T00:00:00.000Z';
const V = '1.0.0';

// Fase 74-05: templates prontos (PT-BR). Placeholders genéricos — channel/pipeline/stage
// ficam vazios para o usuário preencher após instalar (automação criada inativa).
const node = (id: string, node_type: string, node_subtype: string, label: string, config: Record<string, unknown>, x: number, y: number): AutomationNode =>
  ({ id, node_type, node_subtype, label, config, position_x: x, position_y: y, automation_id: '', created_at: now, updated_at: now } as unknown as AutomationNode);
// Fase 107-04: default de saída única é NULL (convenção do canvas — BaseNode não põe id em
// handle único, o form grava null). 'out' quebraria em runtime se o nó virar multi-output
// (selectEdgesForBranch descarta handle desconhecido quando o nó roteia por branch, caso do
// send_template com botões, Onda 2 desta fase). Edges booleanas/dinâmicas continuam passando
// o handle explícito ('true'/'false'/cases/default).
// Fase 107-04b: target_handle SEMPRE null — o único <Handle type="target"> do app
// (BaseNode.tsx) nunca recebe id, então qualquer valor não-null (o 'in' antigo) não bate com
// nenhum handle real e o React Flow descarta a edge do render em silêncio (edge continua no
// banco e executa normal — só a linha no canvas some). Bug real descoberto via Playwright
// (107-04-wizard.spec.ts, task 4 desta fase): os 6 seeds instalavam nós corretos mas ZERO
// conexão visível. Mesma convenção de connection.targetHandle||undefined no onConnect manual.
const edge = (id: string, source_node_id: string, target_node_id: string, source_handle?: string): AutomationEdge =>
  ({ id, source_node_id, target_node_id, source_handle: source_handle ?? null, target_handle: null, automation_id: '', created_at: now } as unknown as AutomationEdge);

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'boas-vindas',
    name: 'Boas-vindas no primeiro contato',
    description: 'Envia uma mensagem de boas-vindas automática quando um novo contato é criado.',
    category: 'Atendimento',
    icon: '👋',
    data: {
      automation: { name: 'Boas-vindas no primeiro contato', description: 'Mensagem automática para novos contatos', trigger_type: 'new_contact' },
      nodes: [
        node('t1', 'trigger', 'new_contact', 'Novo contato', {}, 0, 0),
        node('a1', 'action', 'send_message', 'Enviar boas-vindas',
          { message_template: 'Olá {{contact.name}}! Seja bem-vindo(a). Como podemos te ajudar hoje?' }, 280, 0),
      ],
      edges: [edge('e1', 't1', 'a1')],
      exported_at: now, version: V,
    },
  },
  {
    id: 'fora-horario',
    name: 'Resposta fora do horário comercial',
    description: 'Responde automaticamente quando uma mensagem chega fora do horário de atendimento.',
    category: 'Atendimento',
    icon: '🌙',
    data: {
      automation: { name: 'Resposta fora do horário comercial', description: 'Auto-resposta fora do expediente', trigger_type: 'new_message' },
      nodes: [
        node('t1', 'trigger', 'new_message', 'Nova mensagem', {}, 0, 0),
        node('c1', 'condition', 'business_hours', 'Está no horário?',
          { time_type: 'business', hour_start: '09:00', hour_end: '18:00', days_of_week: [1, 2, 3, 4, 5] }, 280, 0),
        node('a1', 'action', 'send_message', 'Avisar fora do horário',
          { message_template: 'Recebemos sua mensagem! Nosso horário de atendimento é de seg a sex, 9h às 18h. Retornaremos assim que possível.' }, 560, 120),
      ],
      edges: [edge('e1', 't1', 'c1'), edge('e2', 'c1', 'a1', 'false')],
      exported_at: now, version: V,
    },
  },
  {
    id: 'qualificacao-lead',
    name: 'Qualificação de lead',
    description: 'Pergunta o interesse do contato e aplica uma tag conforme a resposta.',
    category: 'Vendas',
    icon: '🎯',
    data: {
      automation: { name: 'Qualificação de lead', description: 'Pergunta e tagueia o lead', trigger_type: 'new_message' },
      nodes: [
        node('t1', 'trigger', 'new_message', 'Nova mensagem', {}, 0, 0),
        node('q1', 'action', 'ai_question', 'Perguntar interesse',
          { question: 'Qual produto ou serviço você procura?', variable: 'interesse' }, 280, 0),
        node('a1', 'action', 'add_tag', 'Marcar como lead', { tag_name: 'lead' }, 560, 0),
      ],
      edges: [edge('e1', 't1', 'q1'), edge('e2', 'q1', 'a1')],
      exported_at: now, version: V,
    },
  },
  {
    id: 'roteador-palavra-chave',
    name: 'Roteador por palavra-chave',
    description: 'Menu por número: 1 encaminha para o comercial, 2 para o suporte; qualquer outra resposta reenvia o menu.',
    category: 'Atendimento',
    icon: '🔀',
    data: {
      automation: { name: 'Roteador por palavra-chave', description: 'Menu 1/2 com fallback', trigger_type: 'new_message' },
      nodes: [
        node('t1', 'trigger', 'new_message', 'Nova mensagem', { type: 'new_message', direction: 'in' }, 0, 0),
        node('c1', 'condition', 'switch', 'Roteia pela resposta',
          { type: 'switch', field: 'message.body', cases: [{ value: '1', handle: 'comercial' }, { value: '2', handle: 'suporte' }], default_handle: 'default' }, 280, 0),
        node('a1', 'action', 'send_message', 'Encaminha para comercial',
          { message_template: 'Perfeito! Vou te conectar com nosso time comercial. Um instante.' }, 560, -140),
        node('a2', 'action', 'send_message', 'Encaminha para suporte',
          { message_template: 'Certo! Nosso suporte vai te atender em instantes.' }, 560, 0),
        node('a3', 'action', 'send_message', 'Reenvia o menu',
          { message_template: 'Olá {{contact.name}}! Como podemos ajudar?\n1 - Comercial\n2 - Suporte' }, 560, 140),
      ],
      edges: [
        edge('e1', 't1', 'c1'),
        edge('e2', 'c1', 'a1', 'comercial'),
        edge('e3', 'c1', 'a2', 'suporte'),
        edge('e4', 'c1', 'a3', 'default'),
      ],
      exported_at: now, version: V,
    },
  },
  {
    id: 'follow-up-pos-template',
    name: 'Follow-up pós-template',
    description: 'Envia um template aprovado, espera 24h e segue caminhos diferentes conforme o contato respondeu ou não.',
    category: 'Vendas',
    icon: '📨',
    data: {
      automation: { name: 'Follow-up pós-template', description: 'Template, espera e branch por resposta', trigger_type: 'manual' },
      nodes: [
        node('t1', 'trigger', 'manual', 'Disparo manual', { type: 'manual' }, 0, 0),
        // channel_id/template_id vazios são placeholders HONESTOS (valores por-org escolhidos
        // no editor após instalar); allowlist exata no seeds.test.ts cobre os 2 erros de lint.
        node('a1', 'action', 'send_template', 'Envia template aprovado',
          { type: 'send_template', channel_id: '', template_id: '', variables: {} }, 280, 0),
        node('w1', 'delay', 'wait_time', 'Espera 24h', { type: 'wait_time', duration_value: 24, duration_unit: 'hours' }, 560, 0),
        node('c1', 'condition', 'replied_to_template', 'Respondeu ao template?', { type: 'replied_to_template', within_hours: 24 }, 840, 0),
        node('a2', 'action', 'send_message', 'Continua a conversa',
          { message_template: 'Oi {{contact.name}}! Que bom que respondeu. Vamos continuar?' }, 1120, -120),
        node('a3', 'action', 'add_tag', 'Marca sem resposta', { tag_name: 'follow-up-sem-resposta' }, 1120, 120),
      ],
      edges: [
        edge('e1', 't1', 'a1'),
        edge('e2', 'a1', 'w1'),
        edge('e3', 'w1', 'c1'),
        edge('e4', 'c1', 'a2', 'true'),
        edge('e5', 'c1', 'a3', 'false'),
      ],
      exported_at: now, version: V,
    },
  },
  {
    id: 'recupera-conversa-parada',
    name: 'Recuperação de conversa parada',
    description: 'Após uma mensagem recebida, espera 24h; se a conversa ficou parada desde então, envia mensagem de reengajamento.',
    category: 'Vendas',
    icon: '⏰',
    data: {
      // DESVIO CONSCIENTE do gatilho "scheduled": scheduled não hidrata conversa e
      // conversation_idle sem context.conversation retorna sempre false (executor
      // index.ts:1541-1543) — scheduled+conversation_idle seria fluxo morto. new_message ->
      // wait 24h -> conversation_idle entrega o mesmo objetivo de forma funcional: cada
      // mensagem agenda uma checagem em 24h, só a execução da última encontra a conversa
      // parada (as anteriores veem last_message_at mais novo e retornam false).
      automation: { name: 'Recuperação de conversa parada', description: 'Reengaja conversas sem movimento há 24h', trigger_type: 'new_message' },
      nodes: [
        node('t1', 'trigger', 'new_message', 'Nova mensagem', { type: 'new_message', direction: 'in' }, 0, 0),
        node('w1', 'delay', 'wait_time', 'Espera 24h', { type: 'wait_time', duration_value: 24, duration_unit: 'hours' }, 280, 0),
        node('c1', 'condition', 'conversation_idle', 'Conversa parada há 24h?', { type: 'conversation_idle', amount: 24, unit: 'hours' }, 560, 0),
        node('a1', 'action', 'send_message', 'Mensagem de reengajamento',
          { message_template: 'Oi {{contact.name}}! Ficou alguma dúvida? Estou por aqui se precisar.' }, 840, -80),
      ],
      edges: [edge('e1', 't1', 'w1'), edge('e2', 'w1', 'c1'), edge('e3', 'c1', 'a1', 'true')],
      exported_at: now, version: V,
    },
  },
];
