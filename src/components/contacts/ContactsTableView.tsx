/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useContactTagsBatch } from "@/hooks/useContactTagsBatch";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import { Tag as TagType } from "@/hooks/useTags";
import { ContactsBulkBar } from "./ContactsBulkBar";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal,
  Phone,
  Edit,
  Trash2,
  Eye,
  MessageSquare,
} from "lucide-react";
import { Contact } from "@/hooks/useContacts";
import { Deal } from "@/hooks/useDeals";
import { formatPhoneDisplay } from "@/lib/phone";

// Grid compartilhado entre header e linhas: garante colunas alinhadas e linhas
// sem sobreposicao (substitui a antiga mini-<table> por linha). Colunas aparecem
// progressivamente por breakpoint, na mesma ordem do DOM (checkbox, nome,
// contatos, tags, dados, acoes). O auto-placement do grid casa as celulas
// visiveis com o template do breakpoint correspondente.
const GRID_COLS =
  "grid items-center gap-3 px-4 " +
  "grid-cols-[48px_minmax(0,1fr)_48px] " +
  "md:grid-cols-[48px_minmax(0,1fr)_176px_48px] " +
  "lg:grid-cols-[48px_minmax(0,1fr)_176px_176px_48px] " +
  "xl:grid-cols-[48px_minmax(0,2fr)_176px_176px_minmax(240px,1fr)_48px]";

// Tag tokens on brand (translucent primary/info/success/warning variants)
const TAG_COLORS = [
  { bg: "bg-primary/15", text: "text-primary-accessible" },
  { bg: "bg-info/15", text: "text-info" },
  { bg: "bg-success/15", text: "text-success" },
  { bg: "bg-warning/15", text: "text-warning" },
  { bg: "bg-primary/10", text: "text-primary-accessible" },
  { bg: "bg-info/10", text: "text-info" },
  { bg: "bg-success/10", text: "text-success" },
  { bg: "bg-warning/10", text: "text-warning" },
];

function getTagColor(tag: string) {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) {
    hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  }
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

function getInitials(name?: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] ?? '';
    const last = Array.from(parts[parts.length - 1])[0] ?? '';
    const initials = (first + last).toUpperCase();
    return initials.replace(/[^\p{L}]/gu, '') || initials || '?';
  }
  const chars = Array.from(name).slice(0, 2).join('').toUpperCase();
  return chars || '?';
}

// formatPhone movido para src/lib/phone.ts como formatPhoneDisplay (72-02)

export interface ContactMetrics {
  totalValue: number;
  dealsCount: number;
  cycleDays: number | null;
  lastPurchaseDays: number | null;
  averageTicket: number;
}

/** Aggregate deal data for a pre-filtered set of deals */
export function computeMetricsFromDeals(contactDeals: Deal[]): ContactMetrics {
  const totalValue = contactDeals.reduce((sum, d) => sum + (d.value || 0), 0);
  const dealsCount = contactDeals.length;
  const averageTicket = dealsCount > 0 ? totalValue / dealsCount : 0;

  let cycleDays: number | null = null;
  let lastPurchaseDays: number | null = null;

  if (contactDeals.length > 0) {
    const sortedByDate = [...contactDeals].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    const newest = sortedByDate[sortedByDate.length - 1];
    const now = new Date();
    lastPurchaseDays = Math.floor(
      (now.getTime() - new Date(newest.created_at).getTime()) / (1000 * 60 * 60 * 24)
    );
    if (sortedByDate.length >= 2) {
      const oldest = sortedByDate[0];
      const totalDays = Math.floor(
        (new Date(newest.created_at).getTime() - new Date(oldest.created_at).getTime()) /
          (1000 * 60 * 60 * 24)
      );
      cycleDays = Math.round(totalDays / (sortedByDate.length - 1));
    }
  }

  return { totalValue, dealsCount, cycleDays, lastPurchaseDays, averageTicket };
}

/** Legacy wrapper - Aggregate deal data per contact */
export function computeContactMetrics(contactId: string, deals: Deal[]): ContactMetrics {
  const contactDeals = deals.filter((d) => d.contact_id === contactId);
  return computeMetricsFromDeals(contactDeals);
}

interface ContactsTableViewProps {
  contacts: Contact[];
  deals: Deal[];
  onEdit: (contact: Contact) => void;
  onDelete: (contactId: string) => void;
  onStartConversation: (contact: Contact) => void;
  onViewDetails: (contact: Contact) => void;
  /** Seleção externa controlada pelo pai (72-04 bulk actions) */
  selectedIds?: Set<string>;
  onSelectionChange?: (ids: Set<string>) => void;
  /** 72-04: callbacks para bulk actions */
  onBulkDelete?: (ids: string[]) => void;
  onBulkInvalidate?: () => void;
}

export function ContactsTableView({
  contacts,
  deals,
  onEdit,
  onDelete,
  onStartConversation,
  onViewDetails,
  selectedIds: externalSelectedIds,
  onSelectionChange,
  onBulkDelete,
  onBulkInvalidate,
}: ContactsTableViewProps) {
  // Suporte a seleção controlada externamente (72-04) ou interna
  const [internalSelectedIds, setInternalSelectedIds] = useState<Set<string>>(new Set());
  const selectedIds = externalSelectedIds ?? internalSelectedIds;
  const setSelectedIds = (updater: (prev: Set<string>) => Set<string>) => {
    if (onSelectionChange) {
      onSelectionChange(updater(selectedIds));
    } else {
      setInternalSelectedIds(updater);
    }
  };

  const allSelected = contacts.length > 0 && selectedIds.size === contacts.length;
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(() => new Set());
    } else {
      setSelectedIds(() => new Set(contacts.map((c) => c.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Pre-compute metrics — O(n+m) optimization
  const metricsMap = useMemo(() => {
    const dealsByContact = new Map<string, Deal[]>();
    deals.forEach((deal) => {
      if (!deal.contact_id) return;
      if (!dealsByContact.has(deal.contact_id)) dealsByContact.set(deal.contact_id, []);
      dealsByContact.get(deal.contact_id)!.push(deal);
    });
    const map = new Map<string, ContactMetrics>();
    contacts.forEach((contact) => {
      map.set(contact.id, computeMetricsFromDeals(dealsByContact.get(contact.id) || []));
    });
    return map;
  }, [contacts, deals]);

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

  // 72-04: batch de tags relacionais (1 query para N contatos) com flag ON
  const unifiedTags = useFeatureFlag('contacts_unified_tags');
  const contactIds = useMemo(() => contacts.map((c) => c.id), [contacts]);
  const { data: tagsBatch = {} } = useContactTagsBatch(
    unifiedTags ? contactIds : []
  );

  // Virtualização (72-02): div scrollável como parent, cada linha um grid em
  // position:absolute via translateY. A altura real de cada linha é MEDIDA pelo
  // virtualizador (ref measureElement + data-index), então linhas mais altas que
  // a estimativa não se sobrepõem — antes a altura era fixa em 64px e o conteúdo
  // transbordava por cima da linha seguinte (ECO-114).
  const parentRef = useRef<HTMLDivElement>(null);
  const ROW_HEIGHT = 64; // estimativa inicial; refinada por medição real

  const rowVirtualizer = useVirtualizer({
    count: contacts.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalHeight = rowVirtualizer.getTotalSize();

  return (
    <div className="card-hud overflow-hidden">
      {/* Header fixo fora do scroll — mesmo grid das linhas para alinhar colunas */}
      <div className={`${GRID_COLS} py-3 border-b border-border/60`}>
        <div className="flex items-center">
          <Checkbox
            checked={allSelected}
            ref={(el) => {
              if (el) (el as any).indeterminate = someSelected;
            }}
            onCheckedChange={toggleAll}
            aria-label="Selecionar todos os contatos"
          />
        </div>
        <div className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">nome</div>
        <div className="hidden md:block text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">contatos</div>
        <div className="hidden lg:block text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">tags</div>
        <div className="hidden xl:block text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">dados</div>
        <div><span className="sr-only">Acoes</span></div>
      </div>

      {contacts.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-muted-foreground font-mono text-sm">// nenhum contato encontrado</p>
        </div>
      ) : (
        /* Viewport virtualizado: max-h-[70vh] com overflow-auto */
        <div
          ref={parentRef}
          className="max-h-[70vh] overflow-auto"
        >
          {/* Spacer de altura total para manter a scrollbar correta */}
          <div style={{ position: "relative", height: totalHeight }}>
            {virtualItems.map((virtualRow) => {
              const contact = contacts[virtualRow.index];
              if (!contact) return null;
              const metrics = metricsMap.get(contact.id) || {
                totalValue: 0,
                dealsCount: 0,
                cycleDays: null,
                lastPurchaseDays: null,
                averageTicket: 0,
              };
              // 72-04: com flag ON usar batch relacional (1 query); com OFF usar legado
              const tagsLegacy: string[] = Array.isArray(contact.attributes_json?.tags)
                ? contact.attributes_json.tags
                : [];
              const tagsRelational: TagType[] = unifiedTags
                ? (tagsBatch[contact.id] ?? [])
                : [];

              return (
                <div
                  key={contact.id}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  className={`group absolute top-0 left-0 w-full ${GRID_COLS} min-h-[64px] py-2 border-b border-border/40 hover:bg-accent/40 ${
                    selectedIds.has(contact.id) ? "bg-accent/60" : ""
                  }`}
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <div className="flex items-center">
                    <Checkbox
                      checked={selectedIds.has(contact.id)}
                      onCheckedChange={() => toggleOne(contact.id)}
                      aria-label={`Selecionar ${contact.name || "contato"}`}
                    />
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="h-9 w-9 flex-shrink-0">
                      <AvatarFallback className="bg-muted text-primary-accessible text-xs font-medium">
                        {getInitials(contact.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="text-foreground tracking-tight truncate">
                        {contact.name || "sem nome"}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                        ticket medio {formatCurrency(metrics.averageTicket)}
                      </div>
                    </div>
                  </div>

                  <div className="hidden md:block min-w-0">
                    {contact.phone ? (
                      <div className="flex items-center gap-1.5 text-sm text-foreground">
                        <Phone className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                        <span className="truncate font-mono tabular-nums">
                          {formatPhoneDisplay(contact.phone)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground font-mono">-</span>
                    )}
                  </div>

                  <div className="hidden lg:block min-w-0">
                    <div className="flex flex-wrap gap-1">
                      {unifiedTags ? (
                        tagsRelational.length === 0 ? (
                          <span className="text-xs text-muted-foreground font-mono">-</span>
                        ) : (
                          <>
                            {tagsRelational.slice(0, 3).map((tag: TagType) => (
                              <span
                                key={tag.id}
                                className="badge-uppercase border border-border/30"
                                style={{
                                  backgroundColor: tag.color ? `${tag.color}20` : undefined,
                                  borderColor: tag.color ? `${tag.color}60` : undefined,
                                  color: tag.color || undefined,
                                }}
                              >
                                {tag.name}
                              </span>
                            ))}
                            {tagsRelational.length > 3 && (
                              <span className="badge-uppercase bg-muted text-muted-foreground font-mono">
                                +{tagsRelational.length - 3}
                              </span>
                            )}
                          </>
                        )
                      ) : (
                        tagsLegacy.length === 0 ? (
                          <span className="text-xs text-muted-foreground font-mono">-</span>
                        ) : (
                          <>
                            {tagsLegacy.slice(0, 3).map((tag, i) => {
                              const color = getTagColor(tag);
                              return (
                                <span
                                  key={i}
                                  className={`badge-uppercase border border-border/30 ${color.bg} ${color.text}`}
                                >
                                  {tag}
                                </span>
                              );
                            })}
                            {tagsLegacy.length > 3 && (
                              <span className="badge-uppercase bg-muted text-muted-foreground font-mono">
                                +{tagsLegacy.length - 3}
                              </span>
                            )}
                          </>
                        )
                      )}
                    </div>
                  </div>

                  <div className="hidden xl:block min-w-0">
                    <div className="flex items-center gap-4 text-xs text-muted-foreground whitespace-nowrap font-mono tabular-nums">
                      <div>
                        <span className="text-foreground">{formatCurrency(metrics.totalValue)}</span>
                      </div>
                      <div>
                        {metrics.dealsCount}{" "}
                        {metrics.dealsCount === 1 ? "compra" : "compras"}
                      </div>
                      <div>
                        ciclo:{" "}
                        {metrics.cycleDays !== null ? `${metrics.cycleDays}d` : "-"}
                      </div>
                      <div>
                        ultima:{" "}
                        {metrics.lastPurchaseDays !== null
                          ? `${metrics.lastPurchaseDays}d`
                          : "-"}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-8 h-8 p-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                          aria-label={`Opcoes para ${contact.name || "contato"}`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => onViewDetails(contact)}>
                          <Eye className="mr-2 h-4 w-4" />
                          ver detalhes
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onEdit(contact)}>
                          <Edit className="mr-2 h-4 w-4" />
                          editar
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onStartConversation(contact)}>
                          <MessageSquare className="mr-2 h-4 w-4" />
                          iniciar conversa
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => onDelete(contact.id)}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 72-04: Bulk Bar (substitui barra simples de "limpar seleção") */}
      {selectedIds.size > 0 && (
        <ContactsBulkBar
          selectedIds={selectedIds}
          contacts={contacts}
          tagsBatch={tagsBatch}
          onClearSelection={() => setSelectedIds(() => new Set())}
          onDeleteMany={(ids) => onBulkDelete?.(ids)}
          onInvalidate={onBulkInvalidate}
        />
      )}
    </div>
  );
}
