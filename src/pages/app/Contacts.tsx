import { useState, useEffect } from "react";
import { useNavigate } from 'react-router-dom';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search,
  Plus,
  Mail,
  Phone,
  Building,
  User,
  Loader2,
  Upload,
  Download,
  UserPlus,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
} from "lucide-react";
import { ImportWizard } from "@/components/contacts/ImportWizard";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useContacts, type Contact } from "@/hooks/useContacts";
import { useContactsSearch } from "@/hooks/useContactsSearch";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { ContactCard } from "@/components/contacts/ContactCard";
import { ContactForm } from "@/components/contacts/ContactForm";
import { CreateConversationDialog } from "@/components/contacts/CreateConversationDialog";
import { ContactsTableView } from "@/components/contacts/ContactsTableView";
import { DeleteContactDialog } from "@/components/contacts/DeleteContactDialog";
import { useDeals } from "@/hooks/useDeals";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { exportToCsv, exportToXlsx } from "@/lib/export";
import { useUndoableAction } from "@/hooks/useUndoableAction";
import { useAddTagToContact } from "@/hooks/useTags";
import { ContactsAdvancedFilters, AdvancedFilterState, EMPTY_ADVANCED_FILTERS } from "@/components/contacts/ContactsAdvancedFilters";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** Shape do row em export_jobs_crmecoup retornado pelo useQuery de polling */
interface ExportJobRow {
  id: string;
  status: string;
  download_url: string | null;
  manifest_json: Record<string, unknown> | null;
  error: string | null;
}

/** Shape genérico de contato usado em handlers legados */
interface ContactLike {
  id: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  attributes_json?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export default function Contacts() {
  const { currentOrganization } = useOrganizationContext();
  const navigate = useNavigate();
  // PERF-03 (Fase 79): a página NÃO baixa mais todos os contatos. A lista vem do
  // useContactsSearch (paginado) e as estatísticas/fontes do RPC get_contact_facets.
  // useContacts entra só pelas mutações (enabled:false não dispara o full-load).
  const { createContact, updateContact, deleteContact } = useContacts({ enabled: false });
  const { deals } = useDeals();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { run: runUndoable } = useUndoableAction();
  const addTagToContact = useAddTagToContact();

  const [pendingDeleteIds, setPendingDeleteIds] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"grid" | "table">(() => {
    try {
      const stored = localStorage.getItem("contacts-view-mode");
      return stored === "table" ? "table" : "grid";
    } catch {
      return "grid";
    }
  });
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebouncedValue(searchTerm, 300);
  const [isContactFormOpen, setIsContactFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [filterSource, setFilterSource] = useState("all");
  // Paginação server-side (72-02)
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;
  const [conversationContact, setConversationContact] = useState<Contact | null>(null);
  const [isConversationDialogOpen, setIsConversationDialogOpen] = useState(false);
  // ONDA0 CON-01: delete seguro com confirmação por nome
  const [contactToDelete, setContactToDelete] = useState<{ id: string; name?: string | null } | null>(null);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  // Filtros avançados server-side (72-04): tags relacionais + datas via search_contacts
  const [advFilters, setAdvFilters] = useState<AdvancedFilterState>(EMPTY_ADVANCED_FILTERS);

  // --- Export assíncrono (72-05) ---
  const [asyncExportJobId, setAsyncExportJobId] = useState<string | null>(null);

  // Busca paginada server-side (72-02): substitui o filtro client-side de texto/fonte
  const { data: searchResult, isLoading: searchLoading } = useContactsSearch({
    search: debouncedSearch,
    page,
    pageSize: PAGE_SIZE,
    source: filterSource === 'all' ? null : filterSource,
    tagIds: advFilters.tagIds.length ? advFilters.tagIds : undefined,
    createdAfter: advFilters.createdAfter,
    createdBefore: advFilters.createdBefore,
  });

  const searchRows = searchResult?.rows ?? [];
  const searchTotal = searchResult?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(searchTotal / PAGE_SIZE));

  // PERF-03 (Fase 79): estatísticas + fontes distintas via RPC server-side (1 chamada),
  // em vez de baixar todos os contatos. Faz o papel do "loading/error inicial" da página.
  const {
    data: facets,
    isLoading: facetsLoading,
    error: facetsError,
  } = useQuery({
    queryKey: ['contact-facets', currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    queryFn: async () => {
      // get_contact_facets é RPC REAL (migration 20260614203000_contact_facets_rpc, #207),
      // mas o types.ts gerado não foi regenerado pós-migration → o nome não está no union.
      // Cast pontual no nome (call funciona em prod, verificado). Remover ao regenerar types.
      const { data, error } = await supabase.rpc('get_contact_facets' as never, {
        p_org_id: currentOrganization!.id,
      } as never);
      if (error) throw error;
      return (data ?? {}) as {
        total?: number;
        with_email?: number;
        with_phone?: number;
        with_company?: number;
        sources?: string[];
      };
    },
  });

  // Resetar para página 1 ao mudar busca ou filtros
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterSource, advFilters]);


  const handleToggleViewMode = (mode: "grid" | "table") => {
    setViewMode(mode);
    try {
      localStorage.setItem("contacts-view-mode", mode);
    } catch {
      // localStorage might be unavailable
    }
  };

  const breadcrumbs = [
    { title: "Dashboard", href: "/app" },
    { title: "Contatos" },
  ];

  // 72-02: lista vem do server (search_contacts RPC). Filtro otimista de pendingDeleteIds (undo).
  // filteredContacts mantido como alias para compatibilidade com handleExportContacts abaixo.
  const filteredContacts = searchRows;
  const visibleContacts = searchRows.filter((c) => !pendingDeleteIds.has(c.id));

  // Obter todas as fontes únicas (PERF-03: via RPC get_contact_facets, não iterando
  // todos os contatos no cliente).
  const getAllSources = (): string[] => {
    return facets?.sources ?? [];
  };

  const handleCreateContact = async (contactData: ContactLike) => {
    if (!currentOrganization) {
      console.error('currentOrganization is null!');
      toast({
        title: "Erro: Organização não carregada",
        description: "Por favor, recarregue a página e tente novamente.",
        variant: "destructive",
      });
      return;
    }

    try {
      const created = await createContact({
        ...contactData,
        org_id: currentOrganization.id,
      } as Omit<Contact, 'id' | 'created_at' | 'updated_at'>);

      toast({
        title: "Contato criado com sucesso!",
        description: "O novo contato foi adicionado à sua base.",
      });

      return created;
    } catch (error) {
      console.error('Erro ao criar contato:', error);
      toast({
        title: "Erro ao criar contato",
        description: error instanceof Error ? error.message : "Ocorreu um erro ao criar o contato. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  // 72-04: Bulk delete com undo agregado (1 toast para N contatos)
  const handleBulkDelete = (ids: string[]) => {
    // Efeito otimista: adicionar todos ao pendingDeleteIds
    setPendingDeleteIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });

    runUndoable({
      message: `${ids.length} contato${ids.length !== 1 ? 's' : ''} excluído${ids.length !== 1 ? 's' : ''}`,
      undoLabel: 'Desfazer',
      windowMs: 10000,
      commit: async () => {
        try {
          await Promise.all(ids.map((id) => deleteContact(id)));
          setPendingDeleteIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
          });
          queryClient.invalidateQueries({ queryKey: ['contacts-search'] });
      queryClient.invalidateQueries({ queryKey: ['contact-facets'] });
          toast({
            title: `${ids.length} contato${ids.length !== 1 ? 's' : ''} removido${ids.length !== 1 ? 's' : ''}`,
            description: 'Exclusão efetivada.',
            variant: 'destructive',
          });
        } catch (e) {
          // Rollback visual
          setPendingDeleteIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
          });
          toast({ title: 'Erro ao excluir', description: 'Não foi possível excluir os contatos.', variant: 'destructive' });
        }
      },
      onUndo: () => {
        setPendingDeleteIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
        toast({ title: 'Exclusão desfeita', description: `${ids.length} contato${ids.length !== 1 ? 's' : ''} mantido${ids.length !== 1 ? 's' : ''}.` });
      },
    });
  };

  // 72-04: callback chamado pelo ContactForm após criar contato com flag ON, para vincular tags
  const handleContactCreated = async (contactId: string, tagIds: string[]) => {
    if (!tagIds.length) return;
    try {
      await Promise.all(
        tagIds.map((tagId) => addTagToContact.mutateAsync({ contactId, tagId }))
      );
      queryClient.invalidateQueries({ queryKey: ['contacts-search'] });
      queryClient.invalidateQueries({ queryKey: ['contact-facets'] });
    } catch (e) {
      console.error('Erro ao vincular tags ao contato:', e);
    }
  };

  const handleEditContact = (contact: Contact) => {
    setEditingContact(contact);
    setIsContactFormOpen(true);
  };

  const handleUpdateContact = async (contactData: ContactLike) => {
    if (!editingContact) return;
    
    try {
      await updateContact(editingContact.id, contactData as Partial<Contact>);
      
      toast({
        title: "Contato atualizado!",
        description: "As informações do contato foram atualizadas.",
      });
      
      setEditingContact(null);
    } catch (error) {
      toast({
        title: "Erro ao atualizar contato",
        description: "Ocorreu um erro ao atualizar o contato. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteContact = (contactOrId: string | { id: string; name?: string | null }) => {
    // ONDA0 CON-01: abrir dialog de confirmação (recebe objeto contato ou id)
    if (typeof contactOrId === 'string') {
      const found = searchRows.find((c) => c.id === contactOrId);
      setContactToDelete(found ? { id: found.id, name: found.name } : { id: contactOrId });
    } else {
      setContactToDelete({ id: contactOrId.id, name: contactOrId.name });
    }
  };

  const handleConfirmDeleteContact = async () => {
    if (!contactToDelete) return;
    const { id, name } = contactToDelete;
    setContactToDelete(null);            // fecha o dialog
    setPendingDeleteIds((prev) => new Set(prev).add(id)); // some da lista (otimista)
    runUndoable({
      message: `Contato "${name || 'sem nome'}" excluído`,
      undoLabel: 'Desfazer',
      windowMs: 10000,
      commit: async () => {
        try {
          await deleteContact(id);
          setPendingDeleteIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
          toast({ title: 'Contato removido', description: 'Exclusão efetivada.', variant: 'destructive' });
        } catch (e) {
          // rollback visual: re-mostra o contato
          setPendingDeleteIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
          toast({ title: 'Erro ao excluir', description: 'Não foi possível excluir o contato.', variant: 'destructive' });
        }
      },
      onUndo: () => {
        // cancela: re-mostra o contato (nada foi deletado no banco)
        setPendingDeleteIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
        toast({ title: 'Exclusão desfeita', description: `"${name || 'sem nome'}" foi mantido.` });
      },
    });
  };

  const handleStartConversation = (contact: Contact) => {
    setConversationContact(contact);
    setIsConversationDialogOpen(true);
  };

  // 72-05: Navega para a rota de detalhe 360
  const handleViewDetails = (contact: Contact) => {
    navigate(`/app/contacts/${contact.id}`);
  };

  const handleExportContacts = async (format: 'csv' | 'xlsx') => {
    try {
      const exportData = filteredContacts.map((contact) => ({
        Nome: contact.name || '',
        Email: contact.email || '',
        Telefone: contact.phone || '',
        Empresa: contact.attributes_json?.company || '',
        Cargo: contact.attributes_json?.position || '',
        Tags: contact.attributes_json?.tags?.join(', ') || '',
        Fonte: contact.attributes_json?.source || '',
        'Data de Criação': new Date(contact.created_at).toLocaleDateString('pt-BR'),
        'Última Atualização': new Date(contact.updated_at).toLocaleDateString('pt-BR'),
      }));
      const fileName = `contatos_${new Date().toISOString().split('T')[0]}`;
      if (format === 'xlsx') {
        await exportToXlsx(exportData, fileName, 'Contatos');
      } else {
        exportToCsv(exportData, fileName);
      }
      toast({
        title: "Contatos exportados!",
        description: `${filteredContacts.length} contato(s) exportado(s) em ${format.toUpperCase()}.`,
      });
    } catch (error) {
      console.error('Erro ao exportar contatos:', error);
      toast({
        title: "Erro ao exportar",
        description: "Ocorreu um erro ao exportar os contatos. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  // --- Polling do job de export assíncrono (72-05) ---
  const { data: asyncExportJobData } = useQuery({
    queryKey: ['async-export-job', asyncExportJobId],
    enabled: !!asyncExportJobId,
    refetchInterval: (q) => {
      const status = (q.state.data as ExportJobRow | null)?.status;
      // Para de pollar quando concluiu
      if (status === 'ready' || status === 'failed') return false;
      return 3000; // pollar a cada 3s
    },
    queryFn: async () => {
      const { data, error } = await supabase
        .from('export_jobs_crmecoup')
        .select('id, status, download_url, manifest_json, error')
        .eq('id', asyncExportJobId ?? '')
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Notificar quando job ficar pronto
  const asyncExportJob = asyncExportJobData as ExportJobRow | null;
  useEffect(() => {
    if (!asyncExportJob) return;
    const { status, download_url } = asyncExportJob;
    if (status === 'ready' && download_url) {
      toast({
        title: "Export pronto!",
        description: "Clique para baixar seus contatos.",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        action: (<a href={download_url} download className="text-primary underline text-sm font-medium">Baixar</a>) as any,
      });
    } else if (status === 'failed') {
      toast({
        title: "Export falhou",
        description: asyncExportJob.error || "Ocorreu um erro ao gerar o export.",
        variant: "destructive",
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asyncExportJob?.status]);

  const handleAsyncExportContacts = async (format: 'csv' | 'xlsx') => {
    if (!currentOrganization?.id) return;
    try {
      const { data, error } = await supabase.functions.invoke('contacts-export', {
        body: { org_id: currentOrganization.id, format },
      });
      if (error) throw error;
      const jobId = data?.job_id;
      if (!jobId) throw new Error('Job ID não retornado');
      setAsyncExportJobId(jobId);
      toast({
        title: "Export iniciado",
        description: "Você será avisado quando o arquivo estiver pronto. A base completa será exportada com tags reais.",
      });
    } catch (e: unknown) {
      toast({
        title: "Erro ao iniciar export",
        description: e instanceof Error ? e.message : "Não foi possível iniciar o export assíncrono.",
        variant: "destructive",
      });
    }
  };

    const handleImportContacts = () => {
    setIsImportDialogOpen(true);
  };

  if (facetsLoading) {
    return (
      <AppLayout breadcrumbs={breadcrumbs}>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </AppLayout>
    );
  }

  if (facetsError) {
    return (
      <AppLayout breadcrumbs={breadcrumbs}>
        <div className="text-center py-12 space-y-3">
          <h2 className="text-xl text-foreground tracking-tight">Erro ao carregar contatos</h2>
          <p className="text-muted-foreground font-mono text-sm">// {(facetsError as Error)?.message}</p>
          <Button onClick={() => window.location.reload()}>
            Tentar novamente
          </Button>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-4 sm:space-y-6 min-w-0">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-[28px] leading-tight tracking-tight text-foreground">Contatos</h1>
            <p className="text-sm text-muted-foreground tracking-tight">
              Gerencie sua base · <span className="font-mono tabular-nums">{searchLoading ? '...' : searchTotal}</span> contatos
            </p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {/* View toggle */}
            <div className="flex items-center border border-border rounded-md">
              <Button
                variant={viewMode === "grid" ? "default" : "ghost"}
                size="sm"
                className="h-8 px-2.5 rounded-r-none"
                onClick={() => handleToggleViewMode("grid")}
                aria-label="Visualização em grade"
                aria-pressed={viewMode === "grid"}
              >
                <LayoutGrid className="w-4 h-4" />
              </Button>
              <Button
                variant={viewMode === "table" ? "default" : "ghost"}
                size="sm"
                className="h-8 px-2.5 rounded-l-none"
                onClick={() => handleToggleViewMode("table")}
                aria-label="Visualização em tabela"
                aria-pressed={viewMode === "table"}
              >
                <List className="w-4 h-4" />
              </Button>
            </div>

            <Button variant="outline" size="sm" onClick={handleImportContacts}>
              <Upload className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Importar</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download className="w-4 h-4 sm:mr-2" />
                  <span className="hidden sm:inline">Exportar</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => handleExportContacts('csv')}>
                  <FileSpreadsheet className="w-4 h-4 mr-2" />
                  Exportar página como CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExportContacts('xlsx')}>
                  <FileSpreadsheet className="w-4 h-4 mr-2" />
                  Exportar página como XLSX
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleAsyncExportContacts('csv')}>
                  <FileText className="w-4 h-4 mr-2" />
                  Exportar tudo (assíncrono)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" onClick={() => setIsContactFormOpen(true)}>
              <Plus className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">Novo contato</span>
            </Button>
          </div>
        </div>

        {/* Banner de status do export assíncrono (72-05) */}
        {asyncExportJobId && asyncExportJob && (
          <div className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${
            asyncExportJob.status === 'ready'
              ? 'bg-success/10 border-success/30 text-success'
              : asyncExportJob.status === 'failed'
              ? 'bg-destructive/10 border-destructive/30 text-destructive'
              : 'bg-muted border-border text-muted-foreground'
          }`}>
            {asyncExportJob.status === 'ready' ? (
              <>
                <Download className="h-4 w-4 shrink-0" />
                <span className="flex-1">Export pronto!</span>
                <a
                  href={asyncExportJob.download_url ?? undefined}
                  download
                  className="font-semibold underline hover:no-underline"
                >
                  Baixar CSV
                </a>
                <button
                  type="button"
                  className="ml-2 text-muted-foreground hover:text-foreground"
                  onClick={() => setAsyncExportJobId(null)}
                  aria-label="Fechar"
                >
                  ×
                </button>
              </>
            ) : asyncExportJob.status === 'failed' ? (
              <>
                <FileText className="h-4 w-4 shrink-0" />
                <span className="flex-1">Export falhou. Tente novamente.</span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setAsyncExportJobId(null)}
                  aria-label="Fechar"
                >
                  ×
                </button>
              </>
            ) : (
              <>
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>Gerando export da base completa... aguarde.</span>
              </>
            )}
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-primary/10 rounded-md flex items-center justify-center border border-primary/20">
                  <UserPlus className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">total</div>
                  <div className="text-2xl font-mono tabular-nums text-foreground">{facets?.total ?? 0}</div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-success">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-success/10 rounded-md flex items-center justify-center border border-success/20">
                  <Mail className="w-5 h-5 text-success" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">com e-mail</div>
                  <div className="text-2xl font-mono tabular-nums text-foreground">
                    {facets?.with_email ?? 0}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-warning">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-warning/10 rounded-md flex items-center justify-center border border-warning/20">
                  <Phone className="w-5 h-5 text-warning" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">com telefone</div>
                  <div className="text-2xl font-mono tabular-nums text-foreground">
                    {facets?.with_phone ?? 0}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card variant="hud" className="border-t-2 border-t-info">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-info/10 rounded-md flex items-center justify-center border border-info/20">
                  <Building className="w-5 h-5 text-info" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">com empresa</div>
                  <div className="text-2xl font-mono tabular-nums text-foreground">
                    {facets?.with_company ?? 0}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filtros */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-4">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar contatos..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <Select value={filterSource} onValueChange={setFilterSource}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Filtrar contatos por fonte">
                <SelectValue placeholder="Fonte" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as fontes</SelectItem>
                {getAllSources().map((source: string) => (
                  <SelectItem key={source} value={source}>
                    {source}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* 72-04: filtros avançados reais (tags relacionais + data) */}
            <ContactsAdvancedFilters
              value={advFilters}
              onChange={setAdvFilters}
            />
          </div>
        </div>

        {/* Lista de Contatos */}
        {searchLoading && visibleContacts.length === 0 ? (
          <Card variant="hud">
            <CardContent className="p-12 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
            </CardContent>
          </Card>
        ) : visibleContacts.length === 0 ? (
          <Card variant="hud">
            <CardContent className="p-12 text-center space-y-3">
              <User className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
              <div className="text-sm font-mono text-muted-foreground">
                // Nenhum contato encontrado
              </div>
              <p className="text-sm text-muted-foreground">
                {searchTerm ? 'Tente alterar os filtros de busca' : 'Comece adicionando seu primeiro contato'}
              </p>
              {!searchTerm && (
                <div className="pt-2">
                  <Button onClick={() => setIsContactFormOpen(true)}>
                    <Plus className="w-4 h-4 mr-2" />
                    Criar primeiro contato
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ) : viewMode === "table" ? (
          <ContactsTableView
            contacts={visibleContacts}
            deals={deals}
            onEdit={handleEditContact}
            onDelete={handleDeleteContact}
            onStartConversation={handleStartConversation}
            onViewDetails={handleViewDetails}
            onBulkDelete={handleBulkDelete}
            onBulkInvalidate={() => queryClient.invalidateQueries({ queryKey: ['contacts-search'] })}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleContacts.map((contact) => (
              <ContactCard
                key={contact.id}
                contact={contact}
                onEdit={handleEditContact}
                onDelete={handleDeleteContact}
                onStartConversation={handleStartConversation}
                onViewDetails={handleViewDetails}
              />
            ))}
          </div>
        )}

        {/* Paginação server-side (72-02) */}
        {searchTotal > PAGE_SIZE && (
          <div className="flex items-center justify-between py-3 border-t border-border/40">
            <span className="text-sm text-muted-foreground font-mono tabular-nums">
              Página {page} de {totalPages} · {searchTotal} contatos
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || searchLoading}
                aria-label="Página anterior"
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || searchLoading}
                aria-label="Próxima página"
              >
                Próxima
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {/* Contact Form */}
        <ContactForm
          open={isContactFormOpen}
          onOpenChange={(open) => {
            setIsContactFormOpen(open);
            if (!open) setEditingContact(null);
          }}
          onSubmit={editingContact ? handleUpdateContact : handleCreateContact}
          contact={editingContact}
          orgId={currentOrganization?.id || ''}
          onCreated={handleContactCreated}
        />

        {/* Create Conversation Dialog */}
        {conversationContact && (
          <CreateConversationDialog
            open={isConversationDialogOpen}
            onOpenChange={setIsConversationDialogOpen}
            contact={conversationContact}
            orgId={currentOrganization?.id || ''}
          />
        )}

        {/* ONDA0 CON-01: Delete Contact Dialog com confirmação por nome */}
        <DeleteContactDialog
          open={!!contactToDelete}
          onOpenChange={(open) => { if (!open) setContactToDelete(null); }}
          contact={contactToDelete}
          onConfirm={handleConfirmDeleteContact}
        />

        {/* Import Wizard (Fase 72-03) */}
        <ImportWizard
          open={isImportDialogOpen}
          onOpenChange={setIsImportDialogOpen}
          orgId={currentOrganization?.id || ''}
          onImported={() => {
            queryClient.invalidateQueries({ queryKey: ['contacts'] });
            queryClient.invalidateQueries({ queryKey: ['contacts-search'] });
      queryClient.invalidateQueries({ queryKey: ['contact-facets'] });
          }}
        />
      </div>
    </AppLayout>
  );
}