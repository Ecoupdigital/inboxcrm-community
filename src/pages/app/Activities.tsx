import { useState, useRef, useMemo, useEffect } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { ActivityCard } from "@/components/activities/ActivityCard";
import { ActivityFilters } from "@/components/activities/ActivityFilters";
import { useInfiniteActivities } from "@/hooks/useActivities";
import { ActivityFilters as Filters } from "@/hooks/useActivities";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useVirtualizer } from "@tanstack/react-virtual";

export default function Activities() {
  const [filters, setFilters] = useState<Filters>({});

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteActivities(filters);

  // Flatten all loaded rows
  const allRows = useMemo(
    () => (data?.pages ?? []).flatMap((p) => p.rows),
    [data]
  );

  // Apply search client-side (same matching as legacy useActivities)
  const visibleRows = useMemo(() => {
    if (!filters.search) return allRows;
    const searchLower = filters.search.toLowerCase();
    return allRows.filter((activity) => {
      const payload = activity.payload_json || {};
      return (
        activity.type.toLowerCase().includes(searchLower) ||
        payload.title?.toLowerCase().includes(searchLower) ||
        payload.description?.toLowerCase().includes(searchLower) ||
        payload.contact_name?.toLowerCase().includes(searchLower) ||
        payload.deal_title?.toLowerCase().includes(searchLower)
      );
    });
  }, [allRows, filters.search]);

  const total = data?.pages[0]?.count ?? 0;

  // Virtualizer
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: visibleRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 120,
    overscan: 10,
    measureElement: (el) => el.getBoundingClientRect().height,
  });

  // Infinite scroll: fetch next page when near the end of visible items
  useEffect(() => {
    const virtualItems = rowVirtualizer.getVirtualItems();
    if (virtualItems.length === 0) return;
    const lastVirtual = virtualItems[virtualItems.length - 1];
    if (
      lastVirtual.index >= visibleRows.length - 10 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      fetchNextPage();
    }
  }, [rowVirtualizer, visibleRows.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <AppLayout
      title="Atividades"
      breadcrumbs={[
        { title: 'Gestao', href: '/app' },
        { title: 'Atividades' },
      ]}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Atividades</h1>
          <p className="text-sm text-muted-foreground tracking-tight">
            Timeline de acoes realizadas na sua organizacao
          </p>
        </div>

        <ActivityFilters filters={filters} onFiltersChange={setFilters} />

        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              {error instanceof Error ? error.message : 'Erro ao carregar atividades'}
            </AlertDescription>
          </Alert>
        )}

        {!isLoading && !error && visibleRows.length === 0 && (
          <div className="text-center py-12">
            <p className="text-muted-foreground font-mono text-sm">
              {filters.type || filters.search || filters.dateFrom || filters.dateTo
                ? '// nenhuma atividade encontrada com os filtros aplicados'
                : '// nenhuma atividade registrada ainda'}
            </p>
          </div>
        )}

        {!isLoading && !error && visibleRows.length > 0 && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted-foreground font-mono tabular-nums uppercase tracking-[0.12em]">
              {total} {total === 1 ? 'atividade' : 'atividades'} ({allRows.length} carregadas)
            </p>

            {/* Virtualized list container */}
            {/* A11Y (scrollable-region-focusable): região rolável precisa ser
                focável por teclado pra quem navega sem mouse. */}
            <div
              ref={parentRef}
              tabIndex={0}
              role="region"
              aria-label="Lista de atividades"
              className="h-[calc(100vh-280px)] overflow-y-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vi) => (
                  <div
                    key={vi.key}
                    data-index={vi.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vi.start}px)`,
                      paddingBottom: '12px',
                    }}
                  >
                    <ActivityCard activity={visibleRows[vi.index]} />
                  </div>
                ))}
              </div>
            </div>

            {/* Fetching next page indicator */}
            {isFetchingNextPage && (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
