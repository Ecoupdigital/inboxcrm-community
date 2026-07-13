/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useRef } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { extractVariables, TEMPLATE_VARIABLES } from "@/lib/template-interpolation";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Search,
  Edit,
  Trash2,
  Copy,
  FileText,
  Loader2,
  Eye,
  BarChart3,
  Paperclip,
  X,
} from "lucide-react";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { validateFileUpload, INBOX_FILE_OPTIONS } from "@/lib/file-validation";
import { canonicalMediaTypeFromMime, extractMediaFilesPath } from "@/lib/channel-media-capabilities";
import { formatBytes } from "@/lib/media-compressor";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

interface MessageTemplate {
  id: string;
  name: string;
  content: string;
  category: string;
  variables: string[];
  is_active: boolean;
  usage_count: number;
  last_used_at: string | null;
  created_at: string;
  media_url?: string | null;
  media_type?: string | null;
  media_mime?: string | null;
  media_filename?: string | null;
  media_size?: number | null;
}

// ECO-124: estado de mídia anexada a um template (já subida no bucket media-files).
export interface TemplateMediaState {
  media_url: string;
  media_type: string;
  media_mime: string;
  media_filename: string | null;
  media_size: number | null;
}

// ECO-124: anexa uma única mídia (imagem/vídeo/PDF/doc) ao template. Sobe direto no
// bucket media-files sob templates/{org_id}/... e devolve o descritor. A legenda é o
// próprio content do template. Limpeza de órfãos é feita pelos handlers de salvar/excluir.
function TemplateMediaInput({
  orgId,
  value,
  onChange,
}: {
  orgId: string;
  value: TemplateMediaState | null;
  onChange: (v: TemplateMediaState | null) => void;
}) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const handleFile = async (file: File) => {
    const v = validateFileUpload(file, INBOX_FILE_OPTIONS);
    if (!v.valid) {
      toast({ title: "Arquivo inválido", description: v.error, variant: "destructive" });
      return;
    }
    try {
      setUploading(true);
      const ext = file.name.split(".").pop() || "bin";
      const path = `templates/${orgId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage
        .from("media-files")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const { data } = supabase.storage.from("media-files").getPublicUrl(path);
      onChange({
        media_url: data.publicUrl,
        media_type: canonicalMediaTypeFromMime(file.type),
        media_mime: file.type,
        media_filename: file.name,
        media_size: file.size,
      });
    } catch (e: any) {
      toast({ title: "Erro no upload da mídia", description: e.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div>
      <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">
        mídia (opcional)
      </Label>
      {value ? (
        <div className="mt-1 flex items-center gap-3 rounded-lg border p-2">
          {value.media_type === "image" ? (
            <img src={value.media_url} alt={value.media_filename || "anexo"} className="h-12 w-12 rounded object-cover" />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded bg-muted">
              <FileText className="h-5 w-5 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">{value.media_filename || value.media_url}</p>
            <p className="text-xs text-muted-foreground font-mono">
              {value.media_type}
              {typeof value.media_size === "number" ? ` · ${formatBytes(value.media_size)}` : ""}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => onChange(null)} aria-label="remover mídia">
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="mt-1"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Paperclip className="h-4 w-4 mr-2" />}
          {uploading ? "Enviando..." : "Anexar mídia"}
        </Button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.xls,.xlsx,.csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
      <p className="text-xs text-muted-foreground mt-1">
        O conteúdo do template vira a legenda. Cada canal valida tipo/tamanho na hora do envio (envio em sessão, dentro da janela 24h).
      </p>
    </div>
  );
}

// Extrai o descritor de mídia de uma linha de template (ou null se só-texto).
function mediaStateFromTemplate(t: { media_url?: string | null; media_type?: string | null; media_mime?: string | null; media_filename?: string | null; media_size?: number | null }): TemplateMediaState | null {
  if (!t.media_url || !t.media_type || !t.media_mime) return null;
  return {
    media_url: t.media_url,
    media_type: t.media_type,
    media_mime: t.media_mime,
    media_filename: t.media_filename ?? null,
    media_size: t.media_size ?? null,
  };
}

// Remove (best-effort) um objeto do bucket media-files a partir da URL pública gravada.
function removeTemplateMediaObject(mediaUrl: string | null | undefined) {
  const path = extractMediaFilesPath(mediaUrl);
  if (path) {
    supabase.storage.from("media-files").remove([path]).then(undefined, () => {});
  }
}

// ECO-122: linha de variáveis clicáveis que insere o token na posição do cursor.
function VariableChips({ onInsert }: { onInsert: (key: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 mt-2">
      <span className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono mr-1">
        inserir variável:
      </span>
      {TEMPLATE_VARIABLES.map((v) => (
        <button
          key={v.key}
          type="button"
          onClick={() => onInsert(v.key)}
          title={`Inserir {{${v.key}}}`}
          className="rounded border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-mono text-primary-accessible transition-colors hover:bg-primary/20"
        >
          {`{{${v.key}}}`}
        </button>
      ))}
    </div>
  );
}

export default function MessageTemplates() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [filteredTemplates, setFilteredTemplates] = useState<MessageTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebouncedValue(searchTerm, 200);
  const [categoryFilter, setCategoryFilter] = useState("all");
  // Fase 75-05: paginação server-side + seleção em lote
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const PAGE_SIZE = 20;
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isPreviewDialogOpen, setIsPreviewDialogOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<MessageTemplate | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<MessageTemplate | null>(null);
  const [previewVariables, setPreviewVariables] = useState<Record<string, string>>({});
  // ECO-124: mídia anexada (já subida) no dialog de criação / edição.
  const [newMedia, setNewMedia] = useState<TemplateMediaState | null>(null);
  const [editMedia, setEditMedia] = useState<TemplateMediaState | null>(null);
  const [editOriginalMediaUrl, setEditOriginalMediaUrl] = useState<string | null>(null);
  const [newTemplate, setNewTemplate] = useState({
    name: "",
    content: "",
    category: "general",
    is_active: true,
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // ECO-122: refs dos textareas de conteúdo p/ inserir variável na posição do cursor.
  const createContentRef = useRef<HTMLTextAreaElement>(null);
  const editContentRef = useRef<HTMLTextAreaElement>(null);

  const insertVariable = (
    ref: React.RefObject<HTMLTextAreaElement>,
    current: string,
    setContent: (next: string) => void,
    key: string,
  ) => {
    const token = `{{${key}}}`;
    const el = ref.current;
    if (!el) {
      setContent(current + token);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const categories = [
    { value: "all", label: "Todas Categorias" },
    { value: "onboarding", label: "🎯 Onboarding" },
    { value: "sales", label: "💰 Vendas" },
    { value: "support", label: "🛟 Suporte" },
    { value: "follow_up", label: "📞 Follow-up" },
    { value: "billing", label: "💳 Cobrança" },
    { value: "general", label: "📋 Geral" },
  ];

  // Fase 75-05: resetar para a 1ª página quando os filtros mudam
  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, categoryFilter]);

  // Fase 75-05: fetch paginado server-side (filtro/busca no servidor)
  useEffect(() => {
    if (currentOrganization?.id) {
      fetchTemplates();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization, page, debouncedSearch, categoryFilter]);

  const fetchTemplates = async () => {
    try {
      setLoading(true);
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      let query = supabase
        .from('message_templates_crmecoup')
        .select('*', { count: 'exact' })
        .eq('org_id', currentOrganization!.id);

      if (categoryFilter !== 'all') {
        query = query.eq('category', categoryFilter);
      }
      if (debouncedSearch) {
        // Escapa chars do PostgREST .or()/ilike (,()* e \) p/ evitar quebra/manipulação do filtro (RV-002).
        const safe = debouncedSearch.replace(/[,()*\\]/g, ' ');
        query = query.or(`name.ilike.%${safe}%,content.ilike.%${safe}%`);
      }

      const { data, error, count } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) throw error;
      setTemplates((data || []) as unknown as MessageTemplate[]);
      setFilteredTemplates((data || []) as unknown as MessageTemplate[]); // server já filtrou/paginou
      setTotalCount(count ?? 0);
    } catch (error: any) {
      console.error('Error fetching templates:', error);
      toast({
        title: "Erro ao carregar respostas",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Fase 75-05: seleção em lote
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    // Coleta as URLs de mídia ANTES de excluir (seleção pode incluir ids fora da página atual).
    const { data: rows } = await supabase
      .from('message_templates_crmecoup')
      .select('media_url')
      .in('id', ids)
      .eq('org_id', currentOrganization!.id);
    const { error } = await supabase
      .from('message_templates_crmecoup')
      .delete()
      .in('id', ids)
      .eq('org_id', currentOrganization!.id);
    if (error) {
      toast({ title: 'Erro ao excluir', description: error.message, variant: 'destructive' });
    } else {
      // Cleanup dos anexos no storage (best-effort).
      (rows || []).forEach((r: any) => removeTemplateMediaObject(r.media_url));
      toast({ title: 'Respostas excluídas', description: `${ids.length} removido(s).` });
      clearSelection();
      fetchTemplates();
    }
  };

  const handleBulkSetActive = async (active: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const { error } = await supabase
      .from('message_templates_crmecoup')
      .update({ is_active: active })
      .in('id', ids)
      .eq('org_id', currentOrganization!.id);
    if (error) {
      toast({ title: 'Erro', description: error.message, variant: 'destructive' });
    } else {
      toast({ title: active ? "Respostas ativadas" : "Respostas desativadas", description: `${ids.length} atualizado(s).` });
      clearSelection();
      fetchTemplates();
    }
  };

  // Fase 75-04: usa o helper compartilhado (reconhece dot-path {{contact.name}})
  const createTemplate = async () => {
    if (!newTemplate.name.trim() || !newTemplate.content.trim()) {
      toast({
        title: "Campos obrigatórios",
        description: "Nome e conteúdo são obrigatórios",
        variant: "destructive",
      });
      return;
    }

    try {
      setSaving(true);
      const variables = extractVariables(newTemplate.content);

      const { error } = await supabase
        .from('message_templates_crmecoup')
        .insert({
          org_id: currentOrganization!.id,
          name: newTemplate.name,
          content: newTemplate.content,
          category: newTemplate.category,
          variables,
          is_active: newTemplate.is_active,
          media_url: newMedia?.media_url ?? null,
          media_type: newMedia?.media_type ?? null,
          media_mime: newMedia?.media_mime ?? null,
          media_filename: newMedia?.media_filename ?? null,
          media_size: newMedia?.media_size ?? null,
        });

      if (error) throw error;

      toast({
        title: "Resposta criada",
        description: "Resposta rápida criada com sucesso!",
      });

      setIsCreateDialogOpen(false);
      setNewTemplate({ name: "", content: "", category: "general", is_active: true });
      setNewMedia(null);
      fetchTemplates();
    } catch (error: any) {
      console.error('Error creating template:', error);
      toast({
        title: "Erro ao criar resposta",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const updateTemplate = async () => {
    if (!editingTemplate) return;

    try {
      setSaving(true);
      const variables = extractVariables(editingTemplate.content);

      const newUrl = editMedia?.media_url ?? null;

      const { error } = await supabase
        .from('message_templates_crmecoup')
        .update({
          name: editingTemplate.name,
          content: editingTemplate.content,
          category: editingTemplate.category,
          variables,
          is_active: editingTemplate.is_active,
          media_url: newUrl,
          media_type: editMedia?.media_type ?? null,
          media_mime: editMedia?.media_mime ?? null,
          media_filename: editMedia?.media_filename ?? null,
          media_size: editMedia?.media_size ?? null,
        })
        .eq('id', editingTemplate.id);

      if (error) throw error;

      // Cleanup: se a mídia mudou/saiu, remove o objeto antigo (órfão).
      if (editOriginalMediaUrl && editOriginalMediaUrl !== newUrl) {
        removeTemplateMediaObject(editOriginalMediaUrl);
      }

      toast({
        title: "Resposta atualizada",
        description: "Resposta rápida atualizada com sucesso!",
      });

      setIsEditDialogOpen(false);
      setEditingTemplate(null);
      setEditMedia(null);
      setEditOriginalMediaUrl(null);
      fetchTemplates();
    } catch (error: any) {
      console.error('Error updating template:', error);
      toast({
        title: "Erro ao atualizar resposta",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteTemplate = async (templateId: string) => {
    try {
      setDeleting(true);
      const tpl = templates.find((t) => t.id === templateId);
      const { error } = await supabase
        .from('message_templates_crmecoup')
        .delete()
        .eq('id', templateId);

      if (error) throw error;

      // Cleanup do anexo no storage (best-effort).
      removeTemplateMediaObject(tpl?.media_url);

      toast({
        title: "Resposta excluída",
        description: "Resposta rápida excluída com sucesso!",
      });

      fetchTemplates();
    } catch (error: any) {
      console.error('Error deleting template:', error);
      toast({
        title: "Erro ao excluir resposta",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
      setTemplateToDelete(null);
    }
  };

  const duplicateTemplate = async (template: MessageTemplate) => {
    try {
      // Copia o objeto de mídia para um novo path — a cópia NÃO pode compartilhar o
      // arquivo do original (senão excluir um apagaria o anexo do outro).
      let dupMedia: TemplateMediaState | null = null;
      const srcPath = extractMediaFilesPath(template.media_url);
      if (srcPath) {
        const ext = srcPath.split('.').pop() || 'bin';
        const destPath = `templates/${currentOrganization!.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const { error: copyErr } = await supabase.storage.from('media-files').copy(srcPath, destPath);
        if (!copyErr) {
          const { data } = supabase.storage.from('media-files').getPublicUrl(destPath);
          dupMedia = {
            media_url: data.publicUrl,
            media_type: template.media_type!,
            media_mime: template.media_mime!,
            media_filename: template.media_filename ?? null,
            media_size: template.media_size ?? null,
          };
        }
      }

      const { error } = await supabase
        .from('message_templates_crmecoup')
        .insert({
          org_id: currentOrganization!.id,
          name: `${template.name} (cópia)`,
          content: template.content,
          category: template.category,
          variables: template.variables,
          is_active: template.is_active,
          media_url: dupMedia?.media_url ?? null,
          media_type: dupMedia?.media_type ?? null,
          media_mime: dupMedia?.media_mime ?? null,
          media_filename: dupMedia?.media_filename ?? null,
          media_size: dupMedia?.media_size ?? null,
        });

      if (error) throw error;

      toast({
        title: "Resposta duplicada",
        description: "Resposta rápida duplicada com sucesso!",
      });

      fetchTemplates();
    } catch (error: any) {
      console.error('Error duplicating template:', error);
      toast({
        title: "Erro ao duplicar resposta",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const openPreview = (template: MessageTemplate) => {
    setPreviewTemplate(template);
    const initialVars: Record<string, string> = {};
    template.variables.forEach(v => {
      initialVars[v] = `[${v}]`;
    });
    setPreviewVariables(initialVars);
    setIsPreviewDialogOpen(true);
  };

  const getPreviewContent = () => {
    if (!previewTemplate) return "";
    let content = previewTemplate.content;
    Object.entries(previewVariables).forEach(([key, value]) => {
      content = content.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
    });
    return content;
  };

  const getCategoryLabel = (category: string) => {
    return categories.find(c => c.value === category)?.label || category;
  };

  return (
    <AppLayout title="Respostas rápidas">
      <div className="p-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Respostas rápidas</h1>
            <p className="text-sm text-muted-foreground tracking-tight">
              Textos prontos que o atendente insere no chat com "/". Para reabrir conversa fora da janela de 24h, use os templates oficiais em Canais.
            </p>
          </div>
          <Button onClick={() => setIsCreateDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Nova resposta
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card variant="hud" className="border-t-2 border-t-primary">
            <CardHeader className="pb-2">
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Total de respostas</div>
              <div className="text-3xl font-mono tabular-nums text-foreground">{templates.length}</div>
            </CardHeader>
          </Card>
          <Card variant="hud" className="border-t-2 border-t-success">
            <CardHeader className="pb-2">
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Respostas ativas</div>
              <div className="text-3xl font-mono tabular-nums text-success">
                {templates.filter(t => t.is_active).length}
              </div>
            </CardHeader>
          </Card>
          <Card variant="hud" className="border-t-2 border-t-info">
            <CardHeader className="pb-2">
              <div className="text-[10px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Mais usado</div>
              <div className="text-lg text-foreground tracking-tight truncate">
                {templates.length > 0
                  ? templates.reduce((prev, current) =>
                      prev.usage_count > current.usage_count ? prev : current
                    ).name
                  : <span className="font-mono text-muted-foreground">// n/a</span>}
              </div>
            </CardHeader>
          </Card>
        </div>

        {/* Filters */}
        <Card variant="hud">
          <CardHeader>
            <div className="flex items-center gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="> Buscar respostas..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
        </Card>

        {/* Templates Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : filteredTemplates.length === 0 ? (
          <Card variant="hud">
            <CardContent className="text-center py-12 space-y-3">
              <FileText className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground font-mono text-sm">// Nenhuma resposta rápida encontrada</p>
              <Button
                variant="outline"
                onClick={() => setIsCreateDialogOpen(true)}
               
              >
                <Plus className="h-4 w-4 mr-2" />
                Criar primeira resposta
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
          {/* Fase 75-05: barra de ações em lote */}
          {selectedIds.size > 0 && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 p-3">
              <span className="text-sm font-medium">{selectedIds.size} selecionado(s)</span>
              <div className="flex-1" />
              <Button variant="outline" size="sm" onClick={() => handleBulkSetActive(true)}>Ativar</Button>
              <Button variant="outline" size="sm" onClick={() => handleBulkSetActive(false)}>Desativar</Button>
              <Button variant="destructive" size="sm" onClick={handleBulkDelete}>Excluir</Button>
              <Button variant="ghost" size="sm" onClick={clearSelection}>Limpar</Button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map((template) => (
              <Card key={template.id} variant="hud" className="flex flex-col transition-colors hover:border-primary/40">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div className="pt-1">
                      <Checkbox
                        checked={selectedIds.has(template.id)}
                        onCheckedChange={() => toggleSelect(template.id)}
                        aria-label={`Selecionar ${template.name}`}
                      />
                    </div>
                    <div className="flex-1 space-y-2 min-w-0">
                      <div className="text-base text-foreground tracking-tight truncate">{template.name}</div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40">
                          {getCategoryLabel(template.category)}
                        </span>
                        {template.is_active ? (
                          <span className="badge-uppercase bg-success/15 text-success border border-success/30">Ativo</span>
                        ) : (
                          <span className="badge-uppercase bg-muted text-muted-foreground border border-border/40">Inativo</span>
                        )}
                        {template.media_url && (
                          <span className="badge-uppercase bg-primary/10 text-primary-accessible border border-primary/20 inline-flex items-center gap-1">
                            <Paperclip className="h-3 w-3" />
                            {template.media_type}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground line-clamp-3 font-mono">
                      {template.content}
                    </p>
                    {template.variables.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {template.variables.map((v) => (
                          <span key={v} className="badge-uppercase bg-primary/10 text-primary-accessible border border-primary/20 font-mono">
                            {`{{${v}}}`}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-4 text-[11px] text-muted-foreground font-mono tabular-nums pt-2 border-t border-border/40">
                      <div className="flex items-center gap-1">
                        <BarChart3 className="h-3 w-3" />
                        {template.usage_count} usos
                      </div>
                      {template.last_used_at && (
                        <span>
                          Último: {format(parseISO(template.last_used_at), "dd/MM/yy", { locale: ptBR })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => openPreview(template)}
                    >
                      <Eye className="h-4 w-4 mr-2" />
                      Preview
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingTemplate(template);
                        setEditMedia(mediaStateFromTemplate(template));
                        setEditOriginalMediaUrl(template.media_url ?? null);
                        setIsEditDialogOpen(true);
                      }}
                      aria-label="editar resposta rápida"
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => duplicateTemplate(template)}
                      aria-label="duplicar resposta rápida"
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setTemplateToDelete(template.id)}
                      aria-label="remover resposta rápida"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Fase 75-05: controles de paginação server-side */}
          {totalCount > PAGE_SIZE && (
            <div className="mt-4 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} de {totalCount}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={(page + 1) * PAGE_SIZE >= totalCount}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </Button>
              </div>
            </div>
          )}
          </>
        )}
      </div>

      {/* Create Dialog */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="tracking-tight">Nova resposta rápida</DialogTitle>
            <DialogDescription>
              Crie uma resposta rápida reutilizável. Use {`{{variavel}}`} para campos dinâmicos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">nome *</Label>
              <Input
                placeholder="> boas-vindas"
                value={newTemplate.name}
                onChange={(e) => setNewTemplate({ ...newTemplate, name: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">categoria</Label>
              <Select
                value={newTemplate.category}
                onValueChange={(value) => setNewTemplate({ ...newTemplate, category: value })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categories.filter(c => c.value !== 'all').map((cat) => (
                    <SelectItem key={cat.value} value={cat.value}>
                      {cat.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">conteúdo *</Label>
              <Textarea
                ref={createContentRef}
                placeholder={`Olá {{nome}}! 👋\n\nBem-vindo à {{empresa}}!`}
                value={newTemplate.content}
                onChange={(e) => setNewTemplate({ ...newTemplate, content: e.target.value })}
                rows={6}
              />
              <VariableChips
                onInsert={(key) =>
                  insertVariable(createContentRef, newTemplate.content, (next) =>
                    setNewTemplate({ ...newTemplate, content: next }), key)
                }
              />
              <p className="text-xs text-muted-foreground mt-1 font-mono">
                {newTemplate.content.trim()
                  ? `// variáveis detectadas: ${extractVariables(newTemplate.content).join(', ') || 'nenhuma'}`
                  : '// digite o conteúdo com {{variavel}} para detectar os campos'}
              </p>
            </div>
            {currentOrganization?.id && (
              <TemplateMediaInput orgId={currentOrganization.id} value={newMedia} onChange={setNewMedia} />
            )}
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">Resposta ativa</Label>
                <p className="text-sm text-muted-foreground">
                  Templates inativos não aparecem para uso
                </p>
              </div>
              <Switch
                checked={newTemplate.is_active}
                onCheckedChange={(checked) => setNewTemplate({ ...newTemplate, is_active: checked })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                // Mídia subida mas não salva vira órfã — limpa ao cancelar.
                if (newMedia) removeTemplateMediaObject(newMedia.media_url);
                setNewMedia(null);
                setIsCreateDialogOpen(false);
              }}
            >
              Cancelar
            </Button>
            <Button onClick={createTemplate} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Criando...
                </>
              ) : (
                "Criar resposta rápida"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      {editingTemplate && (
        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="tracking-tight">Editar resposta rápida</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">nome *</Label>
                <Input
                  value={editingTemplate.name}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">categoria</Label>
                <Select
                  value={editingTemplate.category}
                  onValueChange={(value) => setEditingTemplate({ ...editingTemplate, category: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.filter(c => c.value !== 'all').map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">conteúdo *</Label>
                <Textarea
                  ref={editContentRef}
                  value={editingTemplate.content}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, content: e.target.value })}
                  rows={6}
                />
                <VariableChips
                  onInsert={(key) =>
                    insertVariable(editContentRef, editingTemplate.content, (next) =>
                      setEditingTemplate({ ...editingTemplate, content: next }), key)
                  }
                />
                <p className="text-xs text-muted-foreground mt-1 font-mono">
                  {editingTemplate.content.trim()
                    ? `// variáveis detectadas: ${extractVariables(editingTemplate.content).join(', ') || 'nenhuma'}`
                    : '// digite o conteúdo com {{variavel}} para detectar os campos'}
                </p>
              </div>
              {currentOrganization?.id && (
                <TemplateMediaInput
                  orgId={currentOrganization.id}
                  value={editMedia}
                  onChange={(v) => {
                    // Trocar a mídia no edit: se subimos uma nova agora (diferente da
                    // original e da anterior em tela), a antiga-em-tela vira órfã imediata.
                    if (editMedia && editMedia.media_url !== v?.media_url && editMedia.media_url !== editOriginalMediaUrl) {
                      removeTemplateMediaObject(editMedia.media_url);
                    }
                    setEditMedia(v);
                  }}
                />
              )}
              <div className="flex items-center justify-between rounded-lg border p-3">
                <Label className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground font-mono">Resposta ativa</Label>
                <Switch
                  checked={editingTemplate.is_active}
                  onCheckedChange={(checked) => setEditingTemplate({ ...editingTemplate, is_active: checked })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  // Mídia nova subida no edit mas não salva (e diferente da original) vira órfã.
                  if (editMedia && editMedia.media_url !== editOriginalMediaUrl) {
                    removeTemplateMediaObject(editMedia.media_url);
                  }
                  setIsEditDialogOpen(false);
                  setEditingTemplate(null);
                  setEditMedia(null);
                  setEditOriginalMediaUrl(null);
                }}
              >
                Cancelar
              </Button>
              <Button onClick={updateTemplate} disabled={saving}>
                {saving ? "Salvando..." : "Salvar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Preview Dialog */}
      {previewTemplate && (
        <Dialog open={isPreviewDialogOpen} onOpenChange={setIsPreviewDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="tracking-tight">Preview: {previewTemplate.name}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              {previewTemplate.variables.length > 0 && (
                <div className="space-y-2">
                  <Label>Variáveis (preencha para testar)</Label>
                  {previewTemplate.variables.map((v) => (
                    <Input
                      key={v}
                      placeholder={v}
                      value={previewVariables[v]}
                      onChange={(e) => setPreviewVariables({ ...previewVariables, [v]: e.target.value })}
                    />
                  ))}
                </div>
              )}
              <div>
                <Label>Preview da Mensagem</Label>
                <div className="mt-2 p-4 bg-muted rounded-lg whitespace-pre-wrap">
                  {getPreviewContent()}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Dialog */}
      <AlertDialog open={!!templateToDelete} onOpenChange={(open) => !open && setTemplateToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="tracking-tight">Excluir resposta rápida?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. A resposta rápida será permanentemente excluída.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => templateToDelete && deleteTemplate(templateToDelete)}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Excluindo..." : "Sim, excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
