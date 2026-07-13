import { Bot, Flame, Circle, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Conversation } from '@/hooks/conversations/types';

interface Props {
  conversation: Conversation;
  orgHasAi: boolean;
  size?: 'sm' | 'md';
}

/**
 * Badge visual de estado da conversa baseado em campos HOAA-30.
 *
 * Prioridade de exibicao:
 * 1. Atribuida a humano (assignee_id preenchido) -> icone user
 * 2. Handoff pendente (is_ai_enabled=false + handover_reason) -> icone flame laranja pulse
 * 3. IA atendendo (is_ai_enabled=true + org tem IA) -> icone bot azul
 * 4. Fila pura (sem IA, sem atribuição) -> circulo cinza
 */
export function ConversationStateBadge({ conversation, orgHasAi, size = 'sm' }: Props) {
  const c = conversation;
  const sizeClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5';

  // Atribuida a humano
  if (c.assignee_id) {
    return (
      <span
        title="Atendente atribuido"
        className="inline-flex items-center text-slate-600"
      >
        <User className={sizeClass} />
      </span>
    );
  }

  // Handoff pendente: IA desabilitada e ha motivo de handover
  if (c.is_ai_enabled === false && c.handover_reason) {
    return (
      <span
        title="Handoff pendente — IA pediu humano"
        className={cn('inline-flex items-center text-orange-600', 'animate-pulse')}
      >
        <Flame className={sizeClass} />
      </span>
    );
  }

  // IA atendendo ativamente
  if (c.is_ai_enabled === true && orgHasAi) {
    return (
      <span
        title="IA atendendo"
        className="inline-flex items-center text-blue-500"
      >
        <Bot className={sizeClass} />
      </span>
    );
  }

  // Fila pura: sem IA, sem atribuição
  return (
    <span
      title="Aguardando atendimento"
      className="inline-flex items-center text-slate-400"
    >
      <Circle className={sizeClass} />
    </span>
  );
}
