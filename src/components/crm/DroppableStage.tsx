/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { DealCard } from './DealCard';
import { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';

const CURRENCY_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

interface DroppableStageProps {
  stage: {
    id: string;
    name: string;
    position: number;
  };
  deals: any[];
  onEditDeal: (deal: any) => void;
  onDeleteDeal: (dealId: string) => void;
  onViewDealDetail?: (dealId: string) => void;
  /** Fase 89: mover deal pra outro pipeline/estágio (repassado ao DealCard). */
  onMoveDeal?: (dealId: string) => void;
  valueSum?: number;
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
}

export function DroppableStage({ stage, deals, onEditDeal, onDeleteDeal, onViewDealDetail, onMoveDeal, valueSum, selectionMode, selectedIds, onToggleSelect }: DroppableStageProps) {
  const { isOver, setNodeRef } = useDroppable({
    id: stage.id,
  });

  const [showTopShadow, setShowTopShadow] = useState(false);
  const [showBottomShadow, setShowBottomShadow] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const checkScrollPosition = () => {
    if (!scrollRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    setShowTopShadow(scrollTop > 0);
    setShowBottomShadow(scrollTop < scrollHeight - clientHeight - 1);
  };

  useEffect(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement) return;

    checkScrollPosition();
    scrollElement.addEventListener('scroll', checkScrollPosition);

    const resizeObserver = new ResizeObserver(checkScrollPosition);
    resizeObserver.observe(scrollElement);

    return () => {
      scrollElement.removeEventListener('scroll', checkScrollPosition);
      resizeObserver.disconnect();
    };
  }, [deals.length]);

  return (
    <div ref={setNodeRef} className="flex-shrink-0 w-72 sm:w-80 h-full">
      <div
        className={cn(
          "card-hud h-full flex flex-col transition-all duration-200",
          isOver && "border-primary bg-primary/5 ring-1 ring-primary/40",
        )}
      >
        {/* Header */}
        <div className="flex-shrink-0 px-4 py-3 border-b border-border/60 bg-muted/40 rounded-t-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
              <h3 className="text-xs uppercase tracking-[0.12em] font-semibold text-foreground/90 truncate">
                {stage.name}
              </h3>
            </div>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums px-1.5 py-0.5 rounded bg-background/40 border border-border/40">
              {String(deals.length).padStart(2, '0')}
            </span>
          </div>
          <span
            className="font-mono text-xs text-muted-foreground tabular-nums mt-1 block"
            data-testid={`stage-sum-${stage.id}`}
          >
            {CURRENCY_FORMATTER.format(valueSum ?? 0)}
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col relative min-h-0">
          <SortableContext items={deals.map(d => d.id)} strategy={verticalListSortingStrategy}>
            <div
              ref={scrollRef}
              tabIndex={0}
              role="region"
              aria-label={`Cards do estágio ${stage?.name ?? ''}`}
              className="flex-1 overflow-y-auto p-3 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent"
            >
              {deals.map((deal) => (
                <DealCard
                  key={deal.id}
                  deal={deal}
                  onEdit={onEditDeal}
                  onDelete={onDeleteDeal}
                  onViewDetail={onViewDealDetail}
                  onMoveTo={onMoveDeal}
                  selectionMode={selectionMode}
                  selected={selectedIds?.has(deal.id)}
                  onToggleSelect={onToggleSelect}
                />
              ))}
              {deals.length === 0 && (
                <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
                  <p className="text-xs font-mono">{`// sem deals nesta etapa`}</p>
                </div>
              )}
            </div>
          </SortableContext>

          {/* Scroll shadows */}
          {showTopShadow && (
            <div className="absolute top-0 left-0 right-0 h-4 bg-gradient-to-b from-background/60 to-transparent pointer-events-none z-10" />
          )}
          {showBottomShadow && (
            <div className="absolute bottom-0 left-0 right-0 h-4 bg-gradient-to-t from-background/60 to-transparent pointer-events-none z-10" />
          )}
        </div>
      </div>
    </div>
  );
}
