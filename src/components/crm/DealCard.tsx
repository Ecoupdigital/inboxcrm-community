/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  MoreVertical,
  MoveRight,
  User,
  Calendar,
  Eye,
  Edit,
  Trash2,
  Plus,
  MessageCircle,
  Package,
  GripVertical
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { TagsList } from "@/components/shared/TagsList";
import { ActivityTimeline } from "@/components/contacts/ActivityTimeline";

const CURRENCY_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

interface DealCardProps {
  deal: any;
  onEdit: (deal: any) => void;
  onDelete: (dealId: string) => void;
  onViewDetail?: (dealId: string) => void;
  /** Fase 89: abre o dialog de mover pra outro pipeline/estágio. */
  onMoveTo?: (dealId: string) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}

function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export const DealCard = React.memo(function DealCard({ deal, onEdit, onDelete, onViewDetail, onMoveTo, selectionMode, selected, onToggleSelect }: DealCardProps) {
  // A11Y-005: drag-handle pattern. attributes/listeners vão para um grip dedicado
  // (setActivatorNodeRef) em vez do wrapper. Sem isso, o wrapper recebia role="button"
  // (dos attributes) envolvendo os botões/links do card -> violação WCAG
  // "nested-interactive" (~1 por card). Agora o wrapper é só ref/style; o arrastar
  // (mouse + teclado) acontece pelo grip.
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: deal.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const handleCardClick = () => {
    // Drag agora é só pelo grip, então um clique no corpo do card é sempre clique.
    // O guard de isDragging evita abrir o detalhe logo após soltar um arraste.
    if (!isDragging) {
      onViewDetail?.(deal.id);
    }
  };

  const formatCurrency = (value?: number) => {
    if (value === null || value === undefined) return 'R$ 0,00';
    return CURRENCY_FORMATTER.format(value);
  };

  const formatDateShort = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-BR');
  };

  const contact = deal.contacts_crmecoup;
  const contactName = contact?.name || contact?.email || "sem contato";
  const contactPhone = contact?.phone;
  const contactTags: string[] = contact?.attributes_json?.tags ??
    (deal.contacts_crmecoup?.attributes_json?.tags ?? []);

  // Deal number - use a short numeric suffix from the ID
  const dealNumber = deal.id ? deal.id.slice(-4).toUpperCase() : "0000";

  // Product/intent
  const productLabel = deal.intent || null;

  // Assignee info
  const assigneeName = deal.assignee_name || null;
  const hasAssignee = !!deal.assignee_id;

  // Navigate to inbox with the contact's conversation
  const handleWhatsAppClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (deal.conversation_id) {
      window.location.href = `/app/inbox?conversation=${deal.conversation_id}`;
    } else if (deal.contact_id) {
      // Deals criados pela IA (create_deal) não têm conversation_id — o Inbox
      // resolve a conversa mais recente do contato via ?contact= (Fase 90.2).
      // Antes caía em /app/inbox seco e abria a última conversa de outra pessoa.
      window.location.href = `/app/inbox?contact=${deal.contact_id}`;
    } else if (contactPhone) {
      window.location.href = `/app/inbox`;
    }
  };

  const handleAddAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onEdit(deal);
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="mb-3"
    >
      <Card
        variant="hud"
        className="group hover:border-primary/40"
        onClick={handleCardClick}
      >
        <CardContent className="p-4">
          {/* Checkbox de seleção — visível apenas no selectionMode */}
          {selectionMode && (
            <div
              className="flex items-center mb-2"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <Checkbox
                checked={selected ?? false}
                onCheckedChange={() => onToggleSelect?.(deal.id)}
                data-testid={`deal-checkbox-${deal.id}`}
                aria-label={`Selecionar deal ${deal.title}`}
              />
            </div>
          )}
          {/* Row 1: Avatar + Name + Deal Number */}
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {/* A11Y-005: grip de arraste dedicado (drag handle) — recebe os
                  attributes/listeners do dnd-kit; o card em si deixa de ser role=button. */}
              <button
                ref={setActivatorNodeRef}
                {...attributes}
                {...listeners}
                onClick={(e) => e.stopPropagation()}
                aria-label={`Arrastar deal ${deal.title}`}
                className="flex-shrink-0 -ml-1 p-0.5 rounded text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing touch-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <GripVertical className="h-4 w-4" />
              </button>
              <Avatar className="h-8 w-8 flex-shrink-0">
                <AvatarFallback className="bg-muted text-primary-accessible text-xs font-medium">
                  {getInitials(contact?.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <h4 className="font-medium text-foreground text-sm leading-tight truncate tracking-tight">
                  {contactName}
                </h4>
                <span
                  className={cn(
                    "badge-uppercase mt-1 inline-flex items-center gap-1 max-w-full min-w-0",
                    "bg-primary/10 text-primary-accessible",
                  )}
                  style={{ fontSize: '9px', padding: '2px 6px' }}
                  title={productLabel ?? undefined}
                >
                  <Package className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate leading-[1.3]">{productLabel || "sem produto"}</span>
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              <span
                className="font-mono text-[10px] text-muted-foreground tabular-nums px-1.5 py-0.5 rounded border border-border/60"
              >
                #{dealNumber}
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-6 h-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity focus-visible:opacity-100"
                    aria-label="menu de opcoes do deal"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreVertical className="w-3 h-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEdit(deal); }}>
                    <Edit className="mr-2 h-4 w-4" />
                    editar
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onViewDetail?.(deal.id); }}>
                    <Eye className="mr-2 h-4 w-4" />
                    ver detalhes
                  </DropdownMenuItem>
                  {onMoveTo && (
                    <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onMoveTo(deal.id); }}>
                      <MoveRight className="mr-2 h-4 w-4" />
                      mover para...
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={(e) => { e.stopPropagation(); onDelete(deal.id); }}
                    className="text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    excluir
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Value — destacado em font-mono tabular-nums */}
          <div className="mb-2.5 font-mono text-base text-foreground tabular-nums tracking-tight">
            {formatCurrency(deal.value)}
          </div>

          {/* Row: Attendant */}
          <div className="flex items-center gap-1.5 text-xs mb-1.5">
            <User className="w-3 h-3 text-muted-foreground flex-shrink-0" />
            {hasAssignee ? (
              <span className="text-muted-foreground truncate">
                {assigneeName || "atendente atribuido"}
              </span>
            ) : (
              <span className="text-primary">sem atendente</span>
            )}
          </div>

          {/* Row: Date */}
          <div className="flex items-center gap-1.5 text-xs mb-1.5">
            <Calendar className="w-3 h-3 text-muted-foreground flex-shrink-0" />
            <span className="text-muted-foreground font-mono tabular-nums">
              {formatDateShort(deal.created_at)}
            </span>
          </div>

          {/* Row: Action buttons */}
          <div className="flex items-center justify-end gap-1.5 mb-2">
            <TooltipProvider delayDuration={300}>
              {(deal.conversation_id || contactPhone) && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-7 h-7 p-0 text-success hover:text-success hover:bg-success/10"
                      onClick={handleWhatsAppClick}
                      aria-label="abrir conversa no whatsapp"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <p>abrir conversa</p>
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-7 h-7 p-0 text-muted-foreground hover:text-foreground"
                    onClick={handleAddAction}
                    aria-label="editar deal"
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <p>editar deal</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {/* Row: Tags (attributes_json legado) */}
          {contactTags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-2 border-t border-border/60">
              {contactTags.slice(0, 3).map((tag: string, index: number) => (
                <span
                  key={index}
                  className="badge-uppercase bg-muted text-muted-foreground"
                  style={{ fontSize: '9px', padding: '2px 6px' }}
                >
                  {tag}
                </span>
              ))}
              {contactTags.length > 3 && (
                <span
                  className="badge-uppercase bg-muted text-muted-foreground font-mono"
                  style={{ fontSize: '9px', padding: '2px 6px' }}
                >
                  +{contactTags.length - 3}
                </span>
              )}
            </div>
          )}

          {/* Fase 26-06: tags reais do deal (deal_tags_crmecoup) */}
          <div
            className="pt-2 mt-2 border-t border-border/60"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <TagsList dealId={deal.id} compact maxInline={3} />
          </div>

          {/* Fase 27-04 / ECO-162: timeline compacta (só a próxima pendente + contador).
              Wrapper sem borda/padding — o próprio compact desenha o separador e some
              quando não há pendente, então o card encolhe. stop drag/click. */}
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ActivityTimeline dealId={deal.id} dealContactId={deal.contact_id} compact />
          </div>
        </CardContent>
      </Card>
    </div>
  );
});
