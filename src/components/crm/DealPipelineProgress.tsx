import { Check, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

interface Stage {
  id: string;
  name: string;
  position: number;
}

interface DealPipelineProgressProps {
  stages: Stage[];
  currentStageId: string;
  onStageClick: (stageId: string) => void;
  disabled?: boolean;
}

export function DealPipelineProgress({
  stages,
  currentStageId,
  onStageClick,
  disabled = false,
}: DealPipelineProgressProps) {
  const currentIndex = stages.findIndex(s => s.id === currentStageId);

  if (stages.length === 0) {
    return (
      <div className="flex items-center justify-center py-4 text-sm text-muted-foreground font-mono">
        // nenhuma etapa encontrada
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <div className="flex items-center gap-0 min-w-max px-2 py-4">
        {stages.map((stage, index) => {
          const isPast = index < currentIndex;
          const isCurrent = index === currentIndex;
          const isFuture = index > currentIndex;

          return (
            <div key={stage.id} className="flex items-center">
              {/* Stage dot + label */}
              <button
                type="button"
                onClick={() => onStageClick(stage.id)}
                disabled={disabled}
                className={cn(
                  "flex flex-col items-center gap-2 group transition-all",
                  disabled ? "cursor-default" : "cursor-pointer"
                )}
                aria-label={`Mover para etapa: ${stage.name}`}
                aria-current={isCurrent ? "step" : undefined}
              >
                <div
                  className={cn(
                    "w-8 h-8 rounded-full flex items-center justify-center transition-all text-xs font-medium",
                    isPast && "bg-primary text-primary-foreground",
                    isCurrent && "bg-primary text-primary-foreground ring-4 ring-primary/20",
                    isFuture && "bg-muted text-muted-foreground border-2 border-border",
                    !disabled && "group-hover:scale-110"
                  )}
                >
                  {isPast ? (
                    <Check className="w-4 h-4" />
                  ) : isCurrent ? (
                    <span>{index + 1}</span>
                  ) : (
                    <Clock className="w-3 h-3" />
                  )}
                </div>
                <span
                  className={cn(
                    "text-xs max-w-[80px] text-center truncate",
                    isCurrent && "font-semibold text-foreground",
                    isPast && "text-muted-foreground",
                    isFuture && "text-muted-foreground"
                  )}
                  title={stage.name}
                >
                  {stage.name}
                </span>
              </button>

              {/* Connector line */}
              {index < stages.length - 1 && (
                <div
                  className={cn(
                    "h-0.5 w-8 mx-1 transition-colors mt-[-20px]",
                    index < currentIndex ? "bg-primary" : "bg-border"
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
