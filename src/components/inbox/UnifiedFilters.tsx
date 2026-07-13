/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import {
  Filter,
  X,
  ChevronDown,
  Users,
  MessageSquare,
  CheckCircle,
  Circle,
  Clock,
  ArrowUp,
  ArrowDown,
  UserCheck,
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

interface UnifiedFiltersProps {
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
    snoozed?: number;
    unread: number;
    unassigned: number;
    myAssigned: number;
  };
}

export function UnifiedFilters({
  filters,
  onFiltersChange,
  sort,
  onSortChange,
  channels,
  conversationCounts = {
    total: 0,
    open: 0,
    assigned: 0,
    closed: 0,
    unread: 0,
    unassigned: 0,
    myAssigned: 0
  }
}: UnifiedFiltersProps) {
  const [isOpen, setIsOpen] = useState(false);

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
        return <Circle className="w-3 h-3 text-success" />;
      case 'assigned':
        return <Users className="w-3 h-3 text-warning" />;
      case 'closed':
        return <CheckCircle className="w-3 h-3 text-muted-foreground" />;
      case 'snoozed':
        return <Clock className="w-3 h-3 text-info" />;
      default:
        return <MessageSquare className="w-3 h-3 text-muted-foreground" />;
    }
  };

  const getChannelIcon = (type: string) => {
    switch (type) {
      case "whatsapp":
        return <MessageSquare className="w-3 h-3 text-success" />;
      case "email":
        return <MessageSquare className="w-3 h-3 text-info" />;
      case "webchat":
        return <MessageSquare className="w-3 h-3 text-primary" />;
      default:
        return <MessageSquare className="w-3 h-3 text-muted-foreground" />;
    }
  };

  const activeFiltersCount = getActiveFiltersCount();

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={activeFiltersCount > 0 ? "default" : "outline"}
          size="sm"
          className="h-8 px-3 gap-2"
        >
          <Filter className="w-4 h-4" />
          <span className="hidden sm:inline">Filtros</span>
          {activeFiltersCount > 0 && (
            <Badge variant="secondary" className="h-5 px-1.5 text-xs">
              {activeFiltersCount}
            </Badge>
          )}
          <ChevronDown className="w-3 h-3" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 sm:w-80 max-w-[calc(100vw-2rem)] p-0 max-h-[70vh] overflow-y-auto z-50" align="end" side="bottom" sideOffset={4} collisionPadding={16} avoidCollisions>
        <div className="p-4 space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm">Filtros e Ordenação</h3>
            {activeFiltersCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs text-muted-foreground hover:text-destructive"
                onClick={clearAllFilters}
              >
                <X className="w-3 h-3 mr-1" />
                Limpar
              </Button>
            )}
          </div>

          {/* Status Filter */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Status</Label>
            <div className="grid grid-cols-2 gap-1">
              {[
                { value: 'all', label: 'Todos', count: conversationCounts.total },
                { value: 'open', label: 'Abertas', count: conversationCounts.open },
                { value: 'assigned', label: 'Atribuídas', count: conversationCounts.assigned },
                { value: 'closed', label: 'Fechadas', count: conversationCounts.closed },
                { value: 'snoozed', label: 'Adiadas', count: conversationCounts.snoozed ?? 0 }
              ].map((option) => (
                <Button
                  key={option.value}
                  variant={filters.status === option.value ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 justify-start text-xs"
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

          <Separator />

          {/* Read Status Filter */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Leitura</Label>
            <div className="grid grid-cols-3 gap-1">
              {[
                { value: 'all', label: 'Todas', icon: <Eye className="w-3 h-3" /> },
                { value: 'unread', label: 'Não lidas', icon: <EyeOff className="w-3 h-3 text-destructive" />, count: conversationCounts.unread },
                { value: 'read', label: 'Lidas', icon: <Eye className="w-3 h-3 text-success" /> }
              ].map((option) => (
                <Button
                  key={option.value}
                  variant={filters.readStatus === option.value ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 justify-start text-xs"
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

          <Separator />

          {/* Assignee Filter */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Atribuição</Label>
            <div className="space-y-1">
              <Button
                variant={filters.assignee === 'all' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-7 text-xs"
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
                className="w-full justify-start h-7 text-xs"
                onClick={() => onFiltersChange({ ...filters, assignee: 'me' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <UserCheck className="w-3 h-3 text-info" />
                  <span className="flex-1 text-left">Minhas</span>
                  <span className="text-xs text-muted-foreground">({conversationCounts.myAssigned})</span>
                </div>
              </Button>
              <Button
                variant={filters.assignee === 'unassigned' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-7 text-xs"
                onClick={() => onFiltersChange({ ...filters, assignee: 'unassigned' })}
              >
                <div className="flex items-center gap-2 w-full">
                  <Circle className="w-3 h-3 text-muted-foreground" />
                  <span className="flex-1 text-left">Não atribuídas</span>
                  <span className="text-xs text-muted-foreground">({conversationCounts.unassigned})</span>
                </div>
              </Button>
            </div>
          </div>

          <Separator />

          {/* Channel Filter */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Canal</Label>
            <div className="space-y-1">
              <Button
                variant={filters.channel === 'all' ? "secondary" : "ghost"}
                size="sm"
                className="w-full justify-start h-7 text-xs"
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
                  className="w-full justify-start h-7 text-xs"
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

          <Separator />

          {/* Sort Options */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Ordenar por</Label>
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
                  className="w-full justify-start h-7 text-xs"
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
        </div>
      </PopoverContent>
    </Popover>
  );
}
