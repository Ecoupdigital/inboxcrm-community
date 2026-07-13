import { Clock, Check, CheckCheck, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type MessageStatus = 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'pending';

interface MessageStatusIndicatorProps {
  status: MessageStatus;
  isAI?: boolean;
  className?: string;
}

const statusConfig: Record<MessageStatus, { label: string }> = {
  pending: { label: 'Pendente' },
  queued: { label: 'Na fila' },
  sending: { label: 'Enviando' },
  sent: { label: 'Enviado' },
  delivered: { label: 'Entregue' },
  read: { label: 'Lido' },
  failed: { label: 'Falha no envio' },
};

export function MessageStatusIndicator({ status, isAI = false, className }: MessageStatusIndicatorProps) {
  const config = statusConfig[status] || statusConfig.queued;

  const renderIcon = () => {
    switch (status) {
      case 'pending':
      case 'queued':
        return <Clock className="w-3 h-3 opacity-50" />;
      case 'sending':
        return <Clock className="w-3 h-3 opacity-50 animate-pulse" />;
      case 'sent':
        return <Check className="w-3 h-3 opacity-70" />;
      case 'delivered':
        return <CheckCheck className="w-3 h-3 opacity-60" />;
      case 'read':
        return <CheckCheck className="w-3 h-3 text-info" />;
      case 'failed':
        return <XCircle className="w-3 h-3 text-destructive" />;
      default:
        return <Clock className="w-3 h-3 opacity-50" />;
    }
  };

  return (
    <div
      className={cn("flex items-center gap-1", className)}
      title={config.label}
      aria-label={config.label}
    >
      {renderIcon()}
      {isAI && (
        <span className="text-[10px] leading-none" title="Mensagem enviada pela IA" aria-label="Mensagem da IA">
          🤖
        </span>
      )}
    </div>
  );
}
