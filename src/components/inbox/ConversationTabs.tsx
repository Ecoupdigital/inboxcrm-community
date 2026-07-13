/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import type { Conversation } from '@/hooks/conversations/types';

// Fase 70-03: adicionada aba 'waiting' (Aguardando resposta)
export type InboxTab = 'mine' | 'queue' | 'all' | 'waiting';

interface Props {
  conversations: Conversation[];
  currentUserId: string | undefined;
  activeTab: InboxTab;
  onChange: (t: InboxTab) => void;
  // Fase 70-03: count de waiting vem do server (get_conversation_counts)
  waitingCount?: number;
}

/**
 * 3 abas do Inbox: Minhas / Fila / Todas.
 *
 * Aba Fila exibe contador com pulse vermelho quando ha handoff
 * pendente a mais de 5 minutos sem atendente atribuido.
 */
export function ConversationTabs({ conversations, currentUserId, activeTab, onChange, waitingCount }: Props) {
  const counts = computeTabCounts(conversations, currentUserId);

  const hasUrgentHandoff = conversations.some((c) => {
    if (c.assignee_id) return false;
    if (c.is_ai_enabled !== false || !c.handover_reason) return false;
    if (!c.handed_over_at) return false;
    return (Date.now() - new Date(c.handed_over_at).getTime()) > 5 * 60 * 1000;
  });

  return (
    <Tabs value={activeTab} onValueChange={(v) => onChange(v as InboxTab)}>
      {/* Fase 70-03: 4 abas (inclui Aguardando) */}
      <TabsList className="grid grid-cols-4 w-full h-auto bg-transparent p-0 gap-0 border-b border-border">
        <TabsTrigger
          value="mine"
          className="flex-1 min-w-0 min-h-11 px-1 py-2 overflow-hidden text-xs font-medium tracking-wide text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none transition-colors"
        >
          <span className="pointer-events-none truncate">Minhas</span>
          <span className="pointer-events-none ml-1 font-mono tabular-nums flex-shrink-0">({counts.mine})</span>
        </TabsTrigger>

        <TabsTrigger
          value="queue"
          className={cn(
            'flex-1 min-w-0 min-h-11 px-1 py-2 overflow-hidden text-xs font-medium tracking-wide text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none transition-colors',
            hasUrgentHandoff && 'data-[state=inactive]:text-red-600'
          )}
        >
          <span className="pointer-events-none truncate">Fila</span>
          <span
            className={cn(
              'pointer-events-none ml-1 font-mono tabular-nums flex-shrink-0',
              hasUrgentHandoff
                ? 'text-red-600 animate-pulse font-bold'
                : 'opacity-60'
            )}
          >
            ({counts.queue})
          </span>
        </TabsTrigger>

        <TabsTrigger
          value="all"
          className="flex-1 min-w-0 min-h-11 px-1 py-2 overflow-hidden text-xs font-medium tracking-wide text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none transition-colors"
        >
          <span className="pointer-events-none truncate">Todas</span>
          <span className="pointer-events-none ml-1 font-mono tabular-nums flex-shrink-0">({counts.all})</span>
        </TabsTrigger>

        {/* Fase 70-03: aba Aguardando resposta (SLA — waiting_since IS NOT NULL) */}
        <TabsTrigger
          value="waiting"
          data-testid="tab-waiting"
          className="flex-1 min-w-0 min-h-11 px-1 py-2 overflow-hidden text-xs font-medium tracking-wide text-muted-foreground data-[state=active]:text-foreground data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none bg-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none transition-colors"
        >
          <span className="pointer-events-none truncate">Aguardando</span>
          {(waitingCount ?? 0) > 0 && (
            <span className="pointer-events-none ml-1 font-mono tabular-nums text-amber-500 font-semibold flex-shrink-0">
              ({waitingCount})
            </span>
          )}
        </TabsTrigger>
      </TabsList>

      {/* A11Y-003: cada TabsTrigger do Radix gera aria-controls apontando para um
          TabsContent. Como a lista de conversas é renderizada FORA deste componente
          (separada por ViewTabs/busca), os aria-controls ficavam pendurados (apontando
          para painel inexistente) -> violação axe aria-valid-attr-value. Estes painéis
          sr-only resolvem a referência e descrevem o filtro ativo para leitores de tela,
          sem mudança visual. */}
      <TabsContent value="mine" className="sr-only">Conversas atribuídas a mim</TabsContent>
      <TabsContent value="queue" className="sr-only">Conversas na fila (sem atendente)</TabsContent>
      <TabsContent value="all" className="sr-only">Todas as conversas</TabsContent>
      <TabsContent value="waiting" className="sr-only">Conversas aguardando resposta</TabsContent>
    </Tabs>
  );
}

export function computeTabCounts(
  conversations: Conversation[],
  currentUserId?: string
) {
  // Excluir snoozed dos contadores das abas padrão
  const active = conversations.filter((c) => c.status !== 'snoozed');
  return {
    mine: currentUserId
      ? active.filter((c) => c.assignee_id === currentUserId).length
      : 0,
    queue: active.filter((c) => !c.assignee_id).length,
    all: active.length,
  };
}

export function filterByTab(
  conversations: Conversation[],
  tab: InboxTab,
  currentUserId?: string
): Conversation[] {
  // Excluir snoozed de todas as abas padrão
  const active = conversations.filter((c) => c.status !== 'snoozed');
  switch (tab) {
    case 'mine':
      return currentUserId
        ? active.filter((c) => c.assignee_id === currentUserId)
        : [];
    case 'queue':
      return active.filter((c) => !c.assignee_id);
    // Fase 70-03: aba Aguardando — waiting_since IS NOT NULL, ordenar por mais antigo primeiro
    case 'waiting':
      return active
        .filter((c) => c.waiting_since != null)
        .sort((a, b) => new Date(a.waiting_since!).getTime() - new Date(b.waiting_since!).getTime());
    case 'all':
    default:
      return active;
  }
}
