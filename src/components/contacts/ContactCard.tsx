/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  MoreVertical,
  Mail,
  Phone,
  Building,
  User,
  Edit,
  Trash2,
  Eye,
  MessageSquare
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Contact } from "@/hooks/useContacts";
import { TagsList } from "@/components/shared/TagsList";
import { ActivityTimeline } from "@/components/contacts/ActivityTimeline";

interface ContactCardProps {
  contact: Contact;
  onEdit: (contact: Contact) => void;
  onDelete: (contactId: string) => void;
  onStartConversation: (contact: Contact) => void;
  onViewDetails: (contact: Contact) => void;
}

const SOURCE_TOKEN_MAP: Record<string, string> = {
  website: "bg-info",
  linkedin: "bg-info",
  referral: "bg-success",
  manual: "bg-muted-foreground",
  importacao: "bg-primary",
};

export const ContactCard = React.memo(function ContactCard({ contact, onEdit, onDelete, onStartConversation, onViewDetails }: ContactCardProps) {
  const getSourceColor = (attributes: any) => {
    const src = attributes?.source;
    if (!src) return "bg-muted-foreground";
    return SOURCE_TOKEN_MAP[src] ?? "bg-muted-foreground";
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-BR');
  };

  const getContactTags = () => {
    if (!contact.attributes_json || !contact.attributes_json.tags) return [];
    return Array.isArray(contact.attributes_json.tags) ? contact.attributes_json.tags : [];
  };

  const source = contact.attributes_json?.source || 'manual';

  return (
    <Card variant="hud" className="transition-colors hover:border-primary/40">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-muted border border-border/60 flex items-center justify-center shrink-0">
              <User className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="text-base text-foreground tracking-tight truncate">
                {contact.name || 'sem nome'}
              </div>
              <div className="text-xs text-muted-foreground font-mono truncate">
                {contact.attributes_json?.position || '// sem cargo'}
              </div>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="w-8 h-8 p-0" aria-label="mais opcoes">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEdit(contact)}>
                <Edit className="mr-2 h-4 w-4" />
                editar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onStartConversation(contact)}>
                <MessageSquare className="mr-2 h-4 w-4" />
                iniciar conversa
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onViewDetails(contact)}>
                <Eye className="mr-2 h-4 w-4" />
                ver detalhes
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

        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-2 text-foreground">
            <Building className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="truncate">
              {contact.attributes_json?.company || <span className="text-muted-foreground font-mono">// sem empresa</span>}
            </span>
          </div>
          {contact.email && (
            <div className="flex items-center gap-2 text-foreground">
              <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="truncate font-mono text-xs">{contact.email}</span>
            </div>
          )}
          {contact.phone && (
            <div className="flex items-center gap-2 text-foreground">
              <Phone className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="font-mono tabular-nums text-xs">{contact.phone}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-border/50">
          <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full ${getSourceColor(contact.attributes_json)}`} />
            <span className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">
              {source}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {formatDate(contact.created_at)}
          </span>
        </div>

        {getContactTags().length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {getContactTags().map((tag: string, index: number) => (
              <span key={index} className="badge-uppercase bg-primary/10 text-primary-accessible border border-primary/20">
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Fase 26-06: tags reais (tabela contact_tags_crmecoup) */}
        <div className="pt-1">
          <TagsList contactId={contact.id} />
        </div>

        {/* Fase 27-04: timeline de atividades (call/meeting/note/task) */}
        <div className="pt-2 border-t border-border/50">
          <ActivityTimeline contactId={contact.id} maxItems={3} />
        </div>
      </CardContent>
    </Card>
  );
});
