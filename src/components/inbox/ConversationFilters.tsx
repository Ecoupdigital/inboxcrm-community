/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  X,
  Users,
  MessageSquare,
  CheckCircle,
  Circle,
  Clock,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  UserCheck,
  Hash,
  Eye,
  EyeOff
} from "lucide-react";
import { Channel } from "@/hooks/useChannels";
import { Member } from "@/hooks/useMembers";

export interface ConversationFilter {
  status?: 'open' | 'assigned' | 'closed' | 'snoozed' | 'all';
  assignee?: string | 'unassigned' | 'me' | 'all';
  channel?: string | 'all';
  readStatus?: 'read' | 'unread' | 'all';
  // Fase 70-03: campos avancados que alimentam o RPC list_conversations_page
  // (espelha UnifiedFilters.ConversationFilter — RV-006: elimina a divergencia de tipo
  // que o @ts-nocheck do useConversations escondia).
  waiting?: boolean;
  priority?: string;
  tagIds?: string[];
  dateFrom?: string;
  dateTo?: string;
}

export interface ConversationSort {
  field: 'last_message_at' | 'created_at' | 'contact_name' | 'status';
  direction: 'asc' | 'desc';
}

interface ConversationFiltersProps {
  filters: ConversationFilter;
  onFiltersChange: (filters: ConversationFilter) => void;
  sort: ConversationSort;
  onSortChange: (sort: ConversationSort) => void;
  channels: Channel[];
  members: Member[];
  currentUserId?: string;
  conversationCounts?: {
    total: number;
    open: number;
    assigned: number;
    closed: number;
    unread: number;
    unassigned: number;
    myAssigned: number;
  };
}

export function ConversationFilters({
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  channels,
  members,
  conversationCounts = {
    total: 0,
    open: 0,
    assigned: 0,
    closed: 0,
    unread: 0,
    unassigned: 0,
    myAssigned: 0
  }
}: ConversationFiltersProps) {

  const getActiveFiltersCount = () => {
    let count = 0;
    if (filters.status && filters.status !== 'all') count++;
    if (filters.assignee && filters.assignee !== 'all') count++;
    if (filters.channel && filters.channel !== 'all') count++;
    if (filters.readStatus && filters.readStatus !== 'all') count++;
    return count;
  };

  const clearAllFilters = () => {
    onFiltersChange({
      status: 'all',
      assignee: 'all',
      channel: 'all',
      readStatus: 'all'
    });
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'open':
        return <Circle className="w-3 h-3 text-green-500" />;
      case 'assigned':
        return <Users className="w-3 h-3 text-yellow-500" />;
      case 'closed':
        return <CheckCircle className="w-3 h-3 text-gray-500" />;
      default:
        return <MessageSquare className="w-3 h-3" />;
    }
  };

  const getChannelIcon = (type: string) => {
    switch (type) {
      case "whatsapp":
        return <MessageSquare className="w-3 h-3 text-green-500" />;
      case "email":
        return <MessageSquare className="w-3 h-3 text-blue-500" />;
      case "webchat":
        return <MessageSquare className="w-3 h-3 text-purple-500" />;
      default:
        return <MessageSquare className="w-3 h-3" />;
    }
  };

  const activeFiltersCount = getActiveFiltersCount();

  return (
    <div className="flex items-center gap-1">
      {/* Status Filter Button */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={filters.status && filters.status !== 'all' ? "default" : "ghost"}
            size="sm"
            className="h-8 w-8 p-0"
          >
            {getStatusIcon(filters.status || 'all')}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-48" align="start">
          <div className="space-y-1">
            <div className="font-medium text-sm mb-2">Status</div>
            <div className="space-y-1">
              {[
                { value: 'all', label: 'Todos', count: conversationCounts.total },
                { value: 'open', label: 'Abertas', count: conversationCounts.open },
                { value: 'assigned', label: 'Atribuídas', count: conversationCounts.assigned },
                { value: 'closed', label: 'Fechadas', count: conversationCounts.closed }
              ].map((option) => (
                <Button
                  key={option.value}
                  variant={filters.status === option.value ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start h-8"
                  onClick={() => onFiltersChange({ ...filters, status: option.value as any })}
                >
                  <div className="flex items-center gap-2 w-full">
                    {getStatusIcon(option.value)}
                    <span className="flex-1 text-left">{option.label}</span>
                    <span className="text-xs text-muted-foreground">({option.count})</span>
                  </div>
                </Button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Assignee Filter Button */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={filters.assignee && filters.assignee !== 'all' ? "default" : "ghost"}
            size="sm"
            className="h-8 w-8 p-0"
          >
            <UserCheck className="w-4 h-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-48" align="start">
          <div className="space-y-1">
            <div className="font-medium text-sm mb-2">Atribuição</div>
            <div className="space-y-1">
              <Button
                variant={filters.assignee === 'all' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-8"
                onClick={() => onFiltersChange({ ...filters, assignee: 'all' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <Users className="w-3 h-3" />
                  <span className="flex-1 text-left">Todas</span>
                  <span className="text-xs text-muted-foreground">({conversationCounts.total})</span>
                </div>
              </Button>
              <Button
                variant={filters.assignee === 'me' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-8"
                onClick={() => onFiltersChange({ ...filters, assignee: 'me' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <Users className="w-3 h-3 text-blue-500" />
                  <span className="flex-1 text-left">Minhas</span>
                  <span className="text-xs text-muted-foreground">({conversationCounts.myAssigned})</span>
                </div>
              </Button>
              <Button
                variant={filters.assignee === 'unassigned' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-8"
                onClick={() => onFiltersChange({ ...filters, assignee: 'unassigned' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <Circle className="w-3 h-3 text-gray-400" />
                  <span className="flex-1 text-left">Não atribuídas</span>
                  <span className="text-xs text-muted-foreground">({conversationCounts.unassigned})</span>
                </div>
              </Button>
              {members.map((member) => (
                <Button
                  key={member.user_id}
                  variant={filters.assignee === member.user_id ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start h-8"
                  onClick={() => onFiltersChange({ ...filters, assignee: member.user_id })}
                >
                  <div className="flex items-center gap-2 w-full">
                    <Users className="w-3 h-3 text-purple-500" />
                    <span className="flex-1 text-left">{member.nome}</span>
                  </div>
                </Button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Channel Filter Button */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={filters.channel && filters.channel !== 'all' ? "default" : "ghost"}
            size="sm"
            className="h-8 w-8 p-0"
          >
            <Hash className="w-4 h-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-48" align="start">
          <div className="space-y-1">
            <div className="font-medium text-sm mb-2">Canal</div>
            <div className="space-y-1">
              <Button
                variant={filters.channel === 'all' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-8"
                onClick={() => onFiltersChange({ ...filters, channel: 'all' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <MessageSquare className="w-3 h-3" />
                  <span className="flex-1 text-left">Todos os canais</span>
                </div>
              </Button>
              {channels.map((channel) => (
                <Button
                  key={channel.id}
                  variant={filters.channel === channel.id ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start h-8"
                  onClick={() => onFiltersChange({ ...filters, channel: channel.id })}
                >
                  <div className="flex items-center gap-2 w-full">
                    {getChannelIcon(channel.type)}
                    <span className="flex-1 text-left text-xs">
                      {channel.type.charAt(0).toUpperCase() + channel.type.slice(1)} ({channel.provider})
                    </span>
                  </div>
                </Button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Read Status Filter Button */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant={filters.readStatus && filters.readStatus !== 'all' ? "default" : "ghost"}
            size="sm"
            className="h-8 w-8 p-0"
          >
            {filters.readStatus === 'unread' ? (
              <EyeOff className="w-4 h-4" />
            ) : filters.readStatus === 'read' ? (
              <Eye className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-48" align="start">
          <div className="space-y-1">
            <div className="font-medium text-sm mb-2">Leitura</div>
            <div className="space-y-1">
              {[
                { value: 'all', label: 'Todas', icon: <Eye className="w-3 h-3" /> },
                { value: 'unread', label: 'Não lidas', icon: <EyeOff className="w-3 h-3 text-red-500" />, count: conversationCounts.unread },
                { value: 'read', label: 'Lidas', icon: <Eye className="w-3 h-3 text-green-500" /> }
              ].map((option) => (
                <Button
                  key={option.value}
                  variant={filters.readStatus === option.value ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start h-8"
                  onClick={() => onFiltersChange({ ...filters, readStatus: option.value as any })}
                >
                  <div className="flex items-center gap-2 w-full">
                    {option.icon}
                    <span className="flex-1 text-left">{option.label}</span>
                    {option.count !== undefined && (
                      <span className="text-xs text-muted-foreground">({option.count})</span>
                    )}
                  </div>
                </Button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Sort Button */}
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
          >
            <ArrowUpDown className="w-4 h-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-56" align="start">
          <div className="space-y-1">
            <div className="font-medium text-sm mb-2">Ordenar por</div>
            <div className="space-y-1">
              {[
                { value: 'last_message_at-desc', label: 'Mais recentes', icon: <Clock className="w-3 h-3" />, dir: <ArrowDown className="w-3 h-3" /> },
                { value: 'last_message_at-asc', label: 'Mais antigas', icon: <Clock className="w-3 h-3" />, dir: <ArrowUp className="w-3 h-3" /> },
                { value: 'created_at-desc', label: 'Criação (recente)', icon: <Clock className="w-3 h-3" />, dir: <ArrowDown className="w-3 h-3" /> },
                { value: 'created_at-asc', label: 'Criação (antiga)', icon: <Clock className="w-3 h-3" />, dir: <ArrowUp className="w-3 h-3" /> },
                { value: 'contact_name-asc', label: 'Nome (A-Z)', icon: <Users className="w-3 h-3" />, dir: <ArrowUp className="w-3 h-3" /> },
                { value: 'contact_name-desc', label: 'Nome (Z-A)', icon: <Users className="w-3 h-3" />, dir: <ArrowDown className="w-3 h-3" /> }
              ].map((option) => (
                <Button
                  key={option.value}
                  variant={`${sort.field}-${sort.direction}` === option.value ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start h-8"
                  onClick={() => {
                    const [field, direction] = option.value.split('-') as [ConversationSort['field'], ConversationSort['direction']];
                    onSortChange({ field, direction });
                  }}
                >
                  <div className="flex items-center gap-2">
                    {option.icon}
                    {option.dir}
                    <span>{option.label}</span>
                  </div>
                </Button>
              ))}
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Clear Filters Button (só aparece quando há filtros ativos) */}
      {activeFiltersCount > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
          onClick={clearAllFilters}
        >
          <X className="w-4 h-4" />
        </Button>
      )}
    </div>
  );
}
