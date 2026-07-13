import { Clock, ArrowRight, DollarSign, Tag, User, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

interface Activity {
  id: string;
  type: string;
  payload_json: Record<string, unknown> | null;
  created_at: string;
}

interface DealHistoryTimelineProps {
  activities: Activity[];
  loading?: boolean;
}

function getActivityIcon(type: string) {
  switch (type) {
    case "stage_changed":
      return ArrowRight;
    case "value_changed":
      return DollarSign;
    case "tag_added":
    case "tag_removed":
      return Tag;
    case "assignee_changed":
      return User;
    default:
      return FileText;
  }
}

function getActivityColor(type: string) {
  switch (type) {
    case "stage_changed":
      return "bg-info/15 text-info border border-info/30";
    case "value_changed":
      return "bg-success/15 text-success border border-success/30";
    case "tag_added":
    case "tag_removed":
      return "bg-primary/15 text-primary-accessible border border-primary/30";
    case "assignee_changed":
      return "bg-warning/15 text-warning border border-warning/30";
    default:
      return "bg-muted text-muted-foreground border border-border/60";
  }
}

const ENTITY_LABELS: Record<string, string> = {
  deal: 'Negócio',
  contact: 'Contato',
  conversation: 'Conversa',
  campaign: 'Campanha',
};

function getActivityDescription(activity: Activity): string {
  const payload = activity.payload_json || {};

  // Use explicit title/description when available (generic activities)
  if (payload.title) return String(payload.title);
  if (payload.description) return String(payload.description);

  switch (activity.type) {
    case "stage_changed":
      return `Movido de "${payload.from_stage || '?'}" para "${payload.to_stage || '?'}"`;
    case "value_changed":
      return `Valor alterado de R$ ${payload.from_value || '0'} para R$ ${payload.to_value || '0'}`;
    case "tag_added":
      return `Tag "${payload.tag_name || '?'}" adicionada`;
    case "tag_removed":
      return `Tag "${payload.tag_name || '?'}" removida`;
    case "assignee_changed":
      return `Atendente alterado para "${payload.assignee_name || '?'}"`;
    case "deal_created":
      return "Negócio criado";
    case "note_added":
      return `Nota: "${(payload.note as string)?.substring(0, 50) || ''}..."`;
    default: {
      // Translate entity type prefix if present (deal_*, contact_*, etc.)
      const typeParts = activity.type.split('_');
      const entityLabel = ENTITY_LABELS[typeParts[0]] || null;
      const readable = activity.type.replace(/_/g, ' ');
      return entityLabel
        ? readable.replace(typeParts[0], entityLabel)
        : readable;
    }
  }
}

function formatDateTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DealHistoryTimeline({ activities, loading }: DealHistoryTimelineProps) {
  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => (
          <div key={i} className="flex gap-3 animate-pulse">
            <div className="w-8 h-8 rounded-full bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-4 bg-muted rounded w-3/4" />
              <div className="h-3 bg-muted rounded w-1/4" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
        <Clock className="w-10 h-10 mb-3 opacity-50" />
        <p className="text-sm font-mono">{`// nenhum historico registrado`}</p>
        <p className="text-xs mt-1">as alteracoes no deal aparecerao aqui</p>
      </div>
    );
  }

  return (
    <div className="space-y-0">
      {activities.map((activity, index) => {
        const Icon = getActivityIcon(activity.type);
        const colorClass = getActivityColor(activity.type);
        const isLast = index === activities.length - 1;

        return (
          <div key={activity.id} className="flex gap-3 relative">
            {/* Timeline line */}
            {!isLast && (
              <div className="absolute left-4 top-8 bottom-0 w-px bg-border" />
            )}

            {/* Icon */}
            <div
              className={cn(
                "w-8 h-8 rounded-full flex items-center justify-center shrink-0 z-10",
                colorClass
              )}
            >
              <Icon className="w-4 h-4" />
            </div>

            {/* Content */}
            <div className="flex-1 pb-6">
              <p className="text-sm text-foreground">
                {getActivityDescription(activity)}
              </p>
              <p className="text-xs text-muted-foreground mt-1 font-mono tabular-nums">
                {formatDateTime(activity.created_at)}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
