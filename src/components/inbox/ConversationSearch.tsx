import React, { useRef, useEffect, useCallback } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { X, ChevronUp, ChevronDown, Search } from 'lucide-react';

interface ConversationSearchProps {
  onSearch: (term: string) => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  activeMatch: number;   // 1-based index of active match
  totalMatches: number;
}

export function ConversationSearch({
  onSearch,
  onClose,
  onPrev,
  onNext,
  activeMatch,
  totalMatches,
}: ConversationSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        onPrev();
      } else {
        onNext();
      }
    }
  }, [onClose, onPrev, onNext]);

  return (
    <div className="flex items-center gap-2 px-4 py-2 border-b border-border bg-card/60">
      <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
      <Input
        ref={inputRef}
        placeholder="buscar na conversa..."
        onChange={(e) => onSearch(e.target.value)}
        onKeyDown={handleKeyDown}
        className="h-8 text-sm flex-1"
        aria-label="Buscar mensagens na conversa"
      />
      {totalMatches > 0 && (
        <span className="text-xs text-muted-foreground whitespace-nowrap tabular-nums font-mono">
          {activeMatch} de {totalMatches}
        </span>
      )}
      {totalMatches === 0 && (
        <span className="text-xs text-muted-foreground whitespace-nowrap font-mono">
          // sem resultados
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={onPrev}
        disabled={totalMatches === 0}
        className="h-7 w-7 p-0"
        aria-label="match anterior"
        title="anterior (Shift+Enter)"
      >
        <ChevronUp className="w-4 h-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onNext}
        disabled={totalMatches === 0}
        className="h-7 w-7 p-0"
        aria-label="proximo match"
        title="proximo (Enter)"
      >
        <ChevronDown className="w-4 h-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClose}
        className="h-7 w-7 p-0"
        aria-label="fechar busca"
        title="fechar (Esc)"
      >
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
}
