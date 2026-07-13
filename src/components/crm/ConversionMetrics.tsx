import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Trophy, XCircle, TrendingUp } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { Deal } from "@/hooks/useDeals";

interface Stage {
  id: string;
  name: string;
}

interface ConversionMetricsProps {
  deals: Deal[];
  stages: Stage[];
  pipelineId: string;
}

export function ConversionMetrics({ deals, stages, pipelineId }: ConversionMetricsProps) {
  const metrics = useMemo(() => {
    const pipelineDeals = deals.filter((d) => d.pipeline_id === pipelineId);
    const won = pipelineDeals.filter((d) => d.outcome === "won").length;
    const lost = pipelineDeals.filter((d) => d.outcome === "lost").length;
    const closed = won + lost;
    const conversionRate = closed > 0 ? Math.round((won / closed) * 100) : 0;

    const byStage = stages.map((stage) => {
      const stageDeals = pipelineDeals.filter((d) => d.stage_id === stage.id);
      const stageWon = stageDeals.filter((d) => d.outcome === "won").length;
      const stageLost = stageDeals.filter((d) => d.outcome === "lost").length;
      const stageClosed = stageWon + stageLost;
      const stageRate = stageClosed > 0 ? Math.round((stageWon / stageClosed) * 100) : null;
      return { name: stage.name, won: stageWon, lost: stageLost, total: stageDeals.length, rate: stageRate };
    });

    return { won, lost, closed, conversionRate, byStage };
  }, [deals, stages, pipelineId]);

  if (metrics.closed === 0) {
    return null;
  }

  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            data-testid="conversion-metrics"
            className="flex items-center gap-3 text-sm cursor-default select-none"
          >
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <TrendingUp className="w-3.5 h-3.5" />
              <span className="font-medium text-foreground">{metrics.conversionRate}%</span>
              <span>conversão</span>
            </div>
            <span className="text-border">·</span>
            <div className="flex items-center gap-1 text-green-600">
              <Trophy className="w-3.5 h-3.5" />
              <span className="font-medium">{metrics.won}</span>
              <span className="text-muted-foreground text-xs">ganhos</span>
            </div>
            <span className="text-border">·</span>
            <div className="flex items-center gap-1 text-destructive">
              <XCircle className="w-3.5 h-3.5" />
              <span className="font-medium">{metrics.lost}</span>
              <span className="text-muted-foreground text-xs">perdidos</span>
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="p-3 max-w-xs">
          <p className="font-semibold text-xs mb-2 text-foreground">Conversão por estágio</p>
          <div className="space-y-1">
            {metrics.byStage
              .filter((s) => s.total > 0)
              .map((s) => (
                <div key={s.name} className="flex items-center justify-between gap-4 text-xs">
                  <span className="text-muted-foreground truncate max-w-[120px]">{s.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {s.rate !== null ? (
                      <Badge variant="secondary" className="text-xs py-0 px-1.5">
                        {s.rate}%
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                    <span className="text-muted-foreground">
                      {s.won}W/{s.lost}L
                    </span>
                  </div>
                </div>
              ))}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
