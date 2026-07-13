import { Card, CardContent } from "@/components/ui/card";
import {
  MessageSquare,
  Briefcase,
  User,
  Zap,
  Send,
  Mail,
  LucideIcon
} from "lucide-react";
import { Activity } from "@/hooks/useActivities";

interface ActivityCardProps {
  activity: Activity;
}

export function ActivityCard({ activity }: ActivityCardProps) {
  const getActivityIcon = (type: string): LucideIcon => {
    switch (type) {
      case 'conversation': return MessageSquare;
      case 'deal': return Briefcase;
      case 'contact': return User;
      case 'automation': return Zap;
      case 'campaign': return Send;
      case 'message': return Mail;
      default: return MessageSquare;
    }
  };

  // Token-based styles for icon badge per activity type
  const getActivityTokenClasses = (type: string): string => {
    switch (type) {
      case 'conversation': return 'bg-info/15 text-info border border-info/30';
      case 'deal': return 'bg-success/15 text-success border border-success/30';
      case 'contact': return 'bg-primary/15 text-primary-accessible border border-primary/30';
      case 'automation': return 'bg-warning/15 text-warning border border-warning/30';
      case 'campaign': return 'bg-primary/15 text-primary-accessible border border-primary/30';
      case 'message': return 'bg-info/15 text-info border border-info/30';
      default: return 'bg-muted text-muted-foreground border border-border/40';
    }
  };

  const getActivityLabel = (type: string): string => {
    const labels: Record<string, string> = {
      conversation: 'conversa',
      deal: 'deal',
      DEAL_AUTO_CREATED: 'Deal automático',
      contact: 'contato',
      automation: 'Automação',
      AUTOMACAO: 'Automação',
      campaign: 'campanha',
      message: 'mensagem',
    };
    return labels[type] || type;
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  const getTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));

    if (diffInMinutes < 1) return 'agora';
    if (diffInMinutes < 60) return `${diffInMinutes}min`;

    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}h`;

    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays}d`;
  };

  const Icon = getActivityIcon(activity.type);
  const payload = activity.payload_json || {};

  return (
    <Card variant="hud" className="transition-colors hover:border-primary/40">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-md flex items-center justify-center flex-shrink-0 ${getActivityTokenClasses(activity.type)}`}>
            <Icon className="w-5 h-5" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 mb-1">
              <h3 className="text-sm text-foreground tracking-tight truncate">
                {payload.title || 'atividade'}
              </h3>
              <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40 shrink-0">
                {getActivityLabel(activity.type)}
              </span>
            </div>

            {payload.description && (
              <p className="text-xs text-muted-foreground mb-2 line-clamp-2">
                {payload.description}
              </p>
            )}

            <div className="flex items-center gap-4 text-[11px] text-muted-foreground font-mono tabular-nums">
              <span className="text-foreground">{getTimeAgo(activity.created_at)}</span>
              <span>{formatDate(activity.created_at)}</span>
              {payload.contact_name && (
                <span className="flex items-center gap-1">
                  <User className="w-3 h-3" />
                  {payload.contact_name}
                </span>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
