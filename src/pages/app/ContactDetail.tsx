/**
 * ContactDetail — página de detalhe 360 do contato (rota /app/contacts/:id)
 * Fase 72-05 Tarefa 1
 *
 */
import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft,
  User,
  Mail,
  Phone,
  Building,
  Briefcase,
  Globe,
  Tag,
  MessageSquare,
  DollarSign,
  Edit,
  Merge,
  Trash2,
  ExternalLink,
  Calendar,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { useDeals } from "@/hooks/useDeals";
import type { Contact } from "@/hooks/useContacts";
import { useContactTags } from "@/hooks/useTags";
import { ActivityTimeline } from "@/components/contacts/ActivityTimeline";
import { ContactInteractionsTimeline } from "@/components/contacts/ContactInteractionsTimeline";
import { MergeContactsDialog } from "@/components/contacts/MergeContactsDialog";
import { ContactForm } from "@/components/contacts/ContactForm";
import { DeleteContactDialog } from "@/components/contacts/DeleteContactDialog";
import { formatCnpj } from "@/lib/cnpj";
import {
  attrString,
  formatContactAddress,
  hasAnyContactInfo,
  isReservedContactAttrKey,
} from "@/lib/contactInfoDisplay";
import { EmptyState } from "@/components/shared/EmptyState";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

const breadcrumbs = (name?: string | null): { title: string; href?: string }[] => [
  { title: "Contatos", href: "/app/contacts" },
  { title: name || "Detalhe" },
];

function formatPhone(phone?: string | null) {
  if (!phone) return null;
  // Remove non-digits, show readable format
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 13 && digits.startsWith("55")) {
    // +55 (XX) XXXXX-XXXX
    return `+${digits.slice(0, 2)} (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  return phone;
}

function ContactDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Skeleton className="h-16 w-16 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Skeleton className="h-36 rounded-lg" />
        <Skeleton className="h-36 rounded-lg" />
      </div>
      <Skeleton className="h-48 rounded-lg" />
    </div>
  );
}

export default function ContactDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const orgId = currentOrganization?.id;

  const [mergeOpen, setMergeOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Carrega o contato
  const {
    data: contact,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["contact", id, orgId],
    enabled: !!id && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contacts_crmecoup")
        .select("*")
        .eq("id", id ?? "")
        .eq("org_id", orgId ?? "")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Tags relacionais (reais)
  const { data: tags = [] } = useContactTags(id && contact ? id : null);

  // Deals do contato
  const { deals, loading: dealsLoading } = useDeals();
  const contactDeals = deals.filter((d) => d.contact_id === id);

  // Conversas do contato
  const { data: conversations = [], isLoading: convsLoading } = useQuery({
    queryKey: ["contact-conversations", id, orgId],
    enabled: !!id && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("conversations_crmecoup")
        .select("id, status, updated_at, channel_id")
        .eq("contact_id", id ?? "")
        .eq("org_id", orgId ?? "")
        .order("updated_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data || [];
    },
  });

  if (isLoading) {
    return (
      <AppLayout breadcrumbs={breadcrumbs()}>
        <ContactDetailSkeleton />
      </AppLayout>
    );
  }

  if (error || !contact) {
    return (
      <AppLayout breadcrumbs={breadcrumbs()}>
        <EmptyState
          icon={User}
          title="Contato não encontrado"
          description="O contato não existe ou você não tem acesso a ele."
          action={{ label: "Voltar para Contatos", onClick: () => navigate("/app/contacts"), icon: ArrowLeft }}
        />
      </AppLayout>
    );
  }

  const attrs = (contact.attributes_json ?? {}) as {
    source?: string;
    position?: string;
    company?: string;
    website?: string;
    notes?: string;
    address?: string;
    [k: string]: unknown;
  };
  const sourceLabel = attrs.source || null;

  // Fase 103: ficha B2B no card Informações (cnpj/omie fora dos types gerados)
  const contactWithExtras = contact as typeof contact & {
    cnpj?: string | null;
    omie_customer_code?: number | string | null;
  };
  const contactCnpj = contactWithExtras.cnpj?.trim() || null;
  const omieRaw = contactWithExtras.omie_customer_code;
  const omieCode =
    omieRaw != null && String(omieRaw).trim() !== ""
      ? String(omieRaw)
      : null;
  const companyName = attrString(attrs, "company");
  const positionName = attrString(attrs, "position");
  const websiteUrl = attrString(attrs, "website");
  const notesText = attrString(attrs, "notes");
  const addressLine = formatContactAddress(attrs);
  const hasInfo = hasAnyContactInfo({
    email: contact.email,
    phone: contact.phone,
    cnpj: contactCnpj,
    omie_customer_code: omieCode,
    attributes_json: attrs,
  });

  return (
    <AppLayout breadcrumbs={breadcrumbs(contact.name)}>
      <div className="space-y-6 pb-10">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="flex items-start gap-4 flex-1 min-w-0">
            <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center shrink-0 border border-primary/20">
              <User className="h-8 w-8 text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight truncate">
                {contact.name || "Sem nome"}
              </h1>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-sm text-muted-foreground">
                {attrs.position && (
                  <span className="flex items-center gap-1">
                    <Briefcase className="h-3.5 w-3.5" />
                    {attrs.position}
                  </span>
                )}
                {attrs.company && (
                  <span className="flex items-center gap-1">
                    <Building className="h-3.5 w-3.5" />
                    {attrs.company}
                  </span>
                )}
                {sourceLabel && (
                  <Badge variant="secondary" className="text-xs">
                    {sourceLabel}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground font-mono mt-1">
                criado em{" "}
                {format(new Date(contact.created_at), "dd/MM/yyyy", {
                  locale: ptBR,
                })}
              </p>
            </div>
          </div>

          {/* Ações */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditOpen(true)}
            >
              <Edit className="h-4 w-4 mr-1.5" />
              Editar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMergeOpen(true)}
            >
              <Merge className="h-4 w-4 mr-1.5" />
              Mesclar duplicado
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-1.5" />
              Excluir
            </Button>
          </div>
        </div>

        <Separator />

        {/* Grid principal */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Coluna esquerda: info + tags */}
          <div className="space-y-4">
            {/* Informações de contato — ficha B2B (Fase 103) */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
                  Informações
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {contact.email && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Mail className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">E-mail</p>
                      <a
                        href={`mailto:${contact.email}`}
                        className="block truncate text-primary hover:underline"
                      >
                        {contact.email}
                      </a>
                    </div>
                  </div>
                )}
                {contact.phone && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Phone className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Telefone</p>
                      <span className="font-mono">{formatPhone(contact.phone)}</span>
                    </div>
                  </div>
                )}
                {contactCnpj && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Building className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">CNPJ</p>
                      <span className="font-mono tabular-nums">{formatCnpj(contactCnpj)}</span>
                    </div>
                  </div>
                )}
                {companyName && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Building className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Empresa</p>
                      <span className="break-words">{companyName}</span>
                    </div>
                  </div>
                )}
                {positionName && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Briefcase className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Cargo</p>
                      <span className="break-words">{positionName}</span>
                    </div>
                  </div>
                )}
                {websiteUrl && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Globe className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Site</p>
                      <a
                        href={websiteUrl.startsWith("http") ? websiteUrl : `https://${websiteUrl}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-primary hover:underline"
                      >
                        {websiteUrl}
                      </a>
                    </div>
                  </div>
                )}
                {omieCode != null && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ExternalLink className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Código Omie</p>
                      <span className="font-mono tabular-nums">{omieCode}</span>
                    </div>
                  </div>
                )}
                {addressLine && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Globe className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Endereço</p>
                      <span className="break-words text-muted-foreground">{addressLine}</span>
                    </div>
                  </div>
                )}
                {notesText && (
                  <div className="flex items-start gap-2.5 min-w-0">
                    <User className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Notas</p>
                      <span className="break-words whitespace-pre-wrap">{notesText}</span>
                    </div>
                  </div>
                )}
                {!hasInfo && (
                  <p className="text-muted-foreground text-xs">
                    Nenhuma informação cadastrada.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Tags reais */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  Tags
                </CardTitle>
              </CardHeader>
              <CardContent>
                {tags.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma tag atribuída.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                      <Badge
                        key={tag.id}
                        variant="secondary"
                        style={
                          tag.color
                            ? { backgroundColor: tag.color + "22", color: tag.color, borderColor: tag.color + "44" }
                            : undefined
                        }
                        className="text-xs border"
                      >
                        {tag.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Campos custom */}
            {attrs && Object.keys(attrs).filter(
              (k) => !isReservedContactAttrKey(k)
            ).length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
                    Campos Personalizados
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {Object.entries(attrs)
                    .filter(([k]) => !isReservedContactAttrKey(k))
                    .map(([key, value]) => (
                      <div key={key} className="flex justify-between gap-2 min-w-0">
                        <span className="text-muted-foreground truncate capitalize">
                          {key.replace(/_/g, " ")}
                        </span>
                        <span className="truncate text-right">{String(value)}</span>
                      </div>
                    ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Coluna direita: deals + conversas + atividades + interações */}
          <div className="lg:col-span-2 space-y-6">

            {/* Deals */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-muted-foreground" />
                  Negócios
                  {contactDeals.length > 0 && (
                    <Badge variant="secondary" className="ml-auto font-mono">
                      {contactDeals.length}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {dealsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : contactDeals.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhum negócio vinculado a este contato.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {contactDeals.map((deal) => (
                      <div
                        key={deal.id}
                        className="flex items-center justify-between rounded-md border p-2.5 gap-3 hover:bg-muted/30 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{deal.title}</p>
                          <p className="text-xs text-muted-foreground font-mono">
                            {deal.stages_crmecoup?.name || "Sem etapa"}
                            {deal.value != null &&
                              ` · R$ ${Number(deal.value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`}
                          </p>
                        </div>
                        <Badge
                          variant={
                            deal.outcome === "won"
                              ? "default"
                              : deal.outcome === "lost"
                              ? "destructive"
                              : "secondary"
                          }
                          className="text-xs shrink-0"
                        >
                          {deal.outcome === "won"
                            ? "Ganho"
                            : deal.outcome === "lost"
                            ? "Perdido"
                            : "Aberto"}
                        </Badge>
                      </div>
                    ))}
                    <Link
                      to="/app/crm"
                      className="flex items-center gap-1.5 text-xs text-primary hover:underline mt-2"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Ver todos os negócios no CRM
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Conversas */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-muted-foreground" />
                  Conversas
                  {conversations.length > 0 && (
                    <Badge variant="secondary" className="ml-auto font-mono">
                      {conversations.length}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {convsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : conversations.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma conversa encontrada.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {conversations.map((conv) => (
                      <Link
                        key={conv.id}
                        to={`/app/inbox?conversation=${conv.id}`}
                        className="flex items-center justify-between rounded-md border p-2.5 gap-3 hover:bg-muted/30 transition-colors group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <MessageSquare className="h-4 w-4 text-muted-foreground shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm truncate font-mono text-xs text-muted-foreground">
                              {conv.id.slice(0, 8)}...
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {format(new Date(conv.updated_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge
                            variant={conv.status === "open" ? "default" : "secondary"}
                            className="text-xs"
                          >
                            {conv.status === "open" ? "Aberta" : conv.status === "closed" ? "Fechada" : conv.status}
                          </Badge>
                          <ExternalLink className="h-3 w-3 text-muted-foreground group-hover:text-primary transition-colors" />
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Atividades */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  Atividades
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ActivityTimeline contactId={id} />
              </CardContent>
            </Card>

            {/* Histórico de Interações (componente órfão reaproveitado) */}
            <ContactInteractionsTimeline contactId={id ?? ""} />
          </div>
        </div>
      </div>

      {/* Dialogs */}
      <MergeContactsDialog
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        primaryContact={contact as unknown as Contact}
        orgId={orgId ?? ""}
        onMerged={() => {
          setMergeOpen(false);
          navigate("/app/contacts");
        }}
      />

      {editOpen && (
        <ContactForm
          contact={contact as unknown as Contact}
          open={editOpen}
          onOpenChange={setEditOpen}
          orgId={orgId || ""}
          onSubmit={async (data) => {
            const { error } = await supabase
              .from("contacts_crmecoup")
              .update(data)
              .eq("id", id ?? "")
              .eq("org_id", orgId ?? "");
            if (error) {
              toast({
                title: "Erro ao atualizar",
                description: error.message,
                variant: "destructive",
              });
            } else {
              toast({ title: "Contato atualizado!" });
              refetch();
              setEditOpen(false);
            }
          }}
        />
      )}

      <DeleteContactDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        contact={{ id: contact.id, name: contact.name }}
        onConfirm={async () => {
          const { error } = await supabase
            .from("contacts_crmecoup")
            .delete()
            .eq("id", id ?? "")
            .eq("org_id", orgId ?? "");
          if (error) {
            toast({
              title: "Erro ao excluir",
              description: error.message,
              variant: "destructive",
            });
          } else {
            toast({ title: "Contato excluído", variant: "destructive" });
            navigate("/app/contacts");
          }
        }}
      />
    </AppLayout>
  );
}
