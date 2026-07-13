import React from 'react';
import { ArrowRight, UserCheck, UserX, Clock, AlertTriangle, CheckCircle } from 'lucide-react';
import { Message } from '@/hooks/useMessages';

interface ActivityMessageProps {
  message: Message;
}

export const ActivityMessage = React.memo(function ActivityMessage({ message }: ActivityMessageProps) {
  // body format: "status_changed:open->pending" ou "assigned:user_name" ou "unassigned" ou "snoozed:2026-04-15T10:00:00Z" ou "priority_changed:medium->urgent"
  const parts = message.body?.split(':') || [];
  const action = parts[0];
  const detail = parts.slice(1).join(':');

  const getIcon = () => {
    switch (action) {
      case 'status_changed': return <ArrowRight className="w-3 h-3" />;
      case 'assigned': return <UserCheck className="w-3 h-3" />;
      case 'unassigned': return <UserX className="w-3 h-3" />;
      case 'snoozed': return <Clock className="w-3 h-3" />;
      case 'priority_changed': return <AlertTriangle className="w-3 h-3" />;
      default: return <CheckCircle className="w-3 h-3" />;
    }
  };

  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      open: 'aberto',
      assigned: 'atribuido',
      pending: 'pendente',
      resolved: 'resolvido',
      snoozed: 'adiado',
      closed: 'fechado',
    };
    return labels[status] || status;
  };

  const getPriorityLabel = (priority: string) => {
    const labels: Record<string, string> = {
      low: 'baixa',
      medium: 'media',
      high: 'alta',
      urgent: 'urgente',
    };
    return labels[priority] || priority;
  };

  const getText = () => {
    switch (action) {
      case 'status_changed': {
        const [from, to] = detail.split('->');
        return `status alterado de ${getStatusLabel(from)} para ${getStatusLabel(to)}`;
      }
      case 'assigned': return `atribuido a ${detail}`;
      case 'unassigned': return 'atribuição removida';
      case 'snoozed': {
        try {
          const date = new Date(detail);
          return `conversa adiada ate ${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
        } catch {
          return 'conversa adiada';
        }
      }
      case 'priority_changed': {
        const [from, to] = detail.split('->');
        return `prioridade alterada de ${getPriorityLabel(from)} para ${getPriorityLabel(to)}`;
      }
      default: return message.body;
    }
  };

  const time = new Date(message.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="flex items-center justify-center gap-2 py-2" role="status" aria-label={getText()}>
      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted/50 border border-border/40">
        <span className="text-muted-foreground">{getIcon()}</span>
        <span className="text-[11px] text-muted-foreground">{getText()}</span>
        <span className="text-[9px] font-mono tabular-nums text-muted-foreground/60">{time}</span>
      </div>
    </div>
  );
});
