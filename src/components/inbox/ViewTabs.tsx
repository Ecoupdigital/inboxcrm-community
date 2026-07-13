import React from 'react';
import { X } from 'lucide-react';
import { useConversationViews, ConversationView } from '@/hooks/useConversationViews';
import { ConversationFilter, ConversationSort } from '@/components/inbox/UnifiedFilters';

interface ViewTabsProps {
  activeViewId: string | null;
  onSelectView: (view: ConversationView | null) => void;
  onFiltersChange: (filters: ConversationFilter) => void;
  onSortChange: (sort: ConversationSort) => void;
}

export function ViewTabs({ activeViewId, onSelectView, onFiltersChange, onSortChange }: ViewTabsProps) {
  const { views, loading, deleteView } = useConversationViews();

  if (loading || !views || views.length === 0) return null;

  const handleSelectView = (view: ConversationView) => {
    if (activeViewId === view.id) {
      // Deselect — clear
      onSelectView(null);
      onFiltersChange({});
      return;
    }
    onSelectView(view);
    onFiltersChange(view.filters as unknown as ConversationFilter);
    if (view.sort_field) {
      onSortChange({
        field: view.sort_field as ConversationSort['field'],
        direction: (view.sort_direction || 'desc') as 'asc' | 'desc',
      });
    }
  };

  const handleDelete = async (e: React.MouseEvent, viewId: string) => {
    e.stopPropagation();
    try {
      await deleteView(viewId);
      if (activeViewId === viewId) {
        onSelectView(null);
        onFiltersChange({});
      }
    } catch {
      // toast handled by hook
    }
  };

  return (
    <div
      className="flex items-center gap-1 overflow-x-auto scrollbar-none px-1 py-1"
      role="tablist"
      aria-label="Views salvas"
    >
      {views.map((view) => (
        <div
          key={view.id}
          role="tab"
          aria-selected={activeViewId === view.id}
          onClick={() => handleSelectView(view)}
          className={`flex items-center gap-1 px-2 py-1 rounded text-xs whitespace-nowrap transition-colors group cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-1 ${
            activeViewId === view.id
              ? 'bg-primary/10 text-primary-accessible font-medium'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleSelectView(view); }}
        >
          {view.icon ? <span className="mr-0.5">{view.icon}</span> : null}
          <span>{view.name}</span>
          <button
            onClick={(e) => handleDelete(e, view.id)}
            className="ml-0.5 opacity-0 group-hover:opacity-60 hover:opacity-100 transition-opacity focus:opacity-100"
            aria-label={`remover view ${view.name}`}
            tabIndex={-1}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
}
