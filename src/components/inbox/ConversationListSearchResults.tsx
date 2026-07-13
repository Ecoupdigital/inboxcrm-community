// Fase 70-01: resultados de busca server-side full-text (INBOX-MEL-01)
import React from 'react';
import { Loader2, SearchX } from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useConversationSearch, SearchFilters } from '@/hooks/useConversationSearch';

interface Props {
  query: string;
  filters?: SearchFilters;
  onSelectResult: (conversationId: string) => void;
}

/**
 * Renderiza os resultados de busca full-text server-side.
 * Snippet: substitui <<term>> por <mark> (parse manual — sem injetar HTML cru do banco).
 */
function renderSnippet(snippet: string | null, _query: string): React.ReactNode {
  if (!snippet) {
    // Fallback: mostrar os primeiros 80 chars do body
    return null;
  }
  // Parse: divide por << e >> e envolve em <mark>
  const parts = snippet.split(/<<|>>/);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-yellow-200 text-yellow-900 rounded-sm px-0.5 not-italic">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

export function ConversationListSearchResults({ query, filters, onSelectResult }: Props) {
  const { data: results, isLoading, error } = useConversationSearch(query, filters);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin mr-2" />
        <span className="text-sm">Buscando mensagens...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-destructive gap-2">
        <SearchX className="h-5 w-5" />
        <p className="text-sm">Erro ao buscar mensagens. Tente novamente.</p>
      </div>
    );
  }

  if (!results || results.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground gap-2">
        <SearchX className="h-5 w-5" />
        <p className="text-sm text-center">
          Nenhuma mensagem encontrada para{' '}
          <span className="font-semibold text-foreground">&quot;{query}&quot;</span>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col divide-y divide-border" data-testid="search-results">
      <div className="px-3 py-2 text-xs text-muted-foreground font-medium">
        {results.length === 30 ? '30+ resultados' : `${results.length} resultado${results.length !== 1 ? 's' : ''}`} para &quot;{query}&quot;
      </div>
      {results.map((result) => (
        <button
          key={result.message_id}
          data-testid="search-result-item"
          className="flex flex-col gap-1 px-3 py-3 text-left hover:bg-muted/50 transition-colors w-full"
          onClick={() => onSelectResult(result.conversation_id)}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground truncate">
              {result.contact_name || `Contato ${result.conversation_id.slice(0, 8)}`}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-muted-foreground flex-shrink-0">
              {format(new Date(result.created_at), 'dd/MM/yyyy HH:mm', { locale: ptBR })}
            </span>
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            {result.snippet
              ? renderSnippet(result.snippet, query)
              : result.body?.slice(0, 120) || ''}
          </p>
        </button>
      ))}
    </div>
  );
}
