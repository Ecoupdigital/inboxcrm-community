import { AlertTriangle } from 'lucide-react';
import type { Conversation } from '@/hooks/conversations/types';

interface Props {
  conversation: Conversation;
}

// Fase 39-06: motivos que NÃO representam handover real (IA → humano).
// Esses são pausas implícitas, não devem mostrar banner de "IA passou para humano".
const NON_HANDOFF_REASONS = new Set([
  'manual_pause',          // Fase 39-04: usuário clicou "Pausar IA"
  'human_message_sent',    // Fase 39-03: trigger auto-pause ao atendente enviar msg
]);

/**
 * Banner amarelo no topo da conversa quando há handover ativo da IA pra humano.
 *
 * Exibe horário e motivo. Some quando:
 * - first_attendant_message_at preenchido (humano já respondeu)
 * - assignee_id preenchido (alguém já assumiu a conversa)
 * - handover_reason é "pausa manual" ou "msg humana enviada" (não é handover real)
 */
export function HandoverBanner({ conversation }: Props) {
  // Sem handover ativo
  if (!conversation.handover_reason || !conversation.handed_over_at) {
    return null;
  }

  // Fase 39-06: pausas manuais não são handoff real — esconder banner
  if (NON_HANDOFF_REASONS.has(conversation.handover_reason)) {
    return null;
  }

  // Humano já respondeu: banner some
  if (conversation.first_attendant_message_at) {
    return null;
  }

  // Fase 39-06: alguém já pegou a conversa (mesmo sem responder ainda) — banner some
  if (conversation.assignee_id) {
    return null;
  }

  const time = new Date(conversation.handed_over_at).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="bg-yellow-50 border-l-4 border-yellow-500 px-4 py-2 flex items-center gap-2 text-sm text-yellow-900 flex-shrink-0">
      <AlertTriangle className="h-4 w-4 flex-shrink-0 text-yellow-600" />
      <div className="min-w-0">
        <strong>IA passou para humano às {time}</strong>
        {' — motivo: '}
        <em className="break-words">{conversation.handover_reason}</em>
      </div>
    </div>
  );
}
