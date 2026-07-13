import { useRef, useEffect } from 'react';
import { MessageSquare } from 'lucide-react';

interface CannedResponse {
  id: string;
  name: string;
  content: string;
  category: string | null;
}

interface CannedResponseDropdownProps {
  responses: CannedResponse[];
  isLoading: boolean;
  activeIndex: number;
  onSelect: (response: CannedResponse) => void;
  visible: boolean;
}

export function CannedResponseDropdown({
  responses,
  isLoading,
  activeIndex,
  onSelect,
  visible,
}: CannedResponseDropdownProps) {
  const listRef = useRef<HTMLDivElement>(null);

  // Scroll active item into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-index="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!visible) return null;

  return (
    <div
      ref={listRef}
      className="absolute bottom-full left-0 right-0 mb-1 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg z-50"
      role="listbox"
      aria-label="Respostas rapidas"
    >
      {isLoading && (
        <div className="p-3 text-sm text-muted-foreground text-center">
          carregando templates...
        </div>
      )}
      {!isLoading && responses.length === 0 && (
        <div className="p-3 text-sm text-muted-foreground text-center">
          // nenhum template encontrado
        </div>
      )}
      {responses.map((resp, idx) => (
        <button
          key={resp.id}
          data-index={idx}
          role="option"
          aria-selected={idx === activeIndex}
          onClick={() => onSelect(resp)}
          className={`w-full text-left px-3 py-2 flex items-start gap-2 hover:bg-accent transition-colors ${
            idx === activeIndex ? 'bg-accent' : ''
          }`}
        >
          <MessageSquare className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium truncate">{resp.name}</div>
            <div className="text-xs text-muted-foreground truncate">{resp.content}</div>
          </div>
          {resp.category && (
            <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded flex-shrink-0">
              {resp.category}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
