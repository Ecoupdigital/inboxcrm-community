/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import {
  BookOpen,
  Upload,
  Link as LinkIcon,
  Plus,
  Trash2,
  Search,
  FileText,
  ExternalLink,
  Brain,
} from 'lucide-react';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { validateFileUpload, KNOWLEDGE_BASE_FILE_OPTIONS } from '@/lib/file-validation';
import { useConfirm } from '@/hooks/useConfirm';

interface KnowledgeBaseEntry {
  id: string;
  title: string;
  content: string;
  source_type: 'manual' | 'file' | 'url';
  source_reference: string | null;
  metadata_json: any;
  created_at: string;
  updated_at: string;
}

export default function KnowledgeBase() {
  const { currentOrganization } = useOrganizationContext();
  const [isLoading, setIsLoading] = useState(false);
  const [entries, setEntries] = useState<KnowledgeBaseEntry[]>([]);
  // Fase 75-05: paginação server-side + seleção em lote (por document_group_id)
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const { confirm, ConfirmDialog } = useConfirm();
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set());
  const KB_PAGE_SIZE = 20;
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Form states - Manual
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [manualMetadata, setManualMetadata] = useState('');

  // Form states - URL
  const [urlInput, setUrlInput] = useState('');
  const [urlTitle, setUrlTitle] = useState('');

  // Form states - File
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Carregar entradas da base de conhecimento
  const loadEntries = async () => {
    if (!currentOrganization?.id) return;

    // Fase 75-05: paginação server-side. Mostra 1 entrada por documento (chunk_index=0,
    // o "head" do grupo) — docs legados têm chunk_index=0 (backward-compat).
    const from = page * KB_PAGE_SIZE;
    const to = from + KB_PAGE_SIZE - 1;
    const { data, error, count } = await supabase
      .from('knowledge_base_crmecoup')
      .select('*', { count: 'exact' })
      .eq('org_id', currentOrganization!.id)
      .eq('chunk_index', 0)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('Error loading knowledge base:', error);
      toast.error('Erro ao carregar base de conhecimento');
      return;
    }

    setEntries((data || []) as unknown as KnowledgeBaseEntry[]);
    setTotalCount(count ?? 0);
  };

  useEffect(() => {
    loadEntries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id, page]);

  // Fase 75-02: re-indexação ao trocar embedding_model (dry-run conta; depois re-embeda em lotes)
  const [reindexing, setReindexing] = useState(false);
  const handleReindex = async () => {
    if (!currentOrganization?.id) return;
    setReindexing(true);
    try {
      const dry = await supabase.functions.invoke('reindex-knowledge-base', {
        body: { orgId: currentOrganization!.id, dry_run: true },
      });
      const pending = dry.data?.pending ?? 0;
      if (dry.error || dry.data?.success === false) {
        throw new Error(dry.error?.message || dry.data?.error || 'Falha ao checar re-indexação');
      }
      if (pending === 0) {
        toast.success('Tudo já está indexado com o modelo atual.');
        return;
      }
      toast.info(`Re-indexando ${pending} documento(s)...`);
      let done = false;
      let guard = 0;
      while (!done && guard < 50) {
        const res = await supabase.functions.invoke('reindex-knowledge-base', {
          body: { orgId: currentOrganization!.id },
        });
        if (res.error || res.data?.success === false) {
          throw new Error(res.error?.message || res.data?.error || 'Falha na re-indexação');
        }
        done = res.data?.done ?? true;
        guard++;
      }
      toast.success('Re-indexação concluída.');
      loadEntries();
    } catch (error: unknown) {
      toast.error((error as Error).message || 'Erro na re-indexação');
    } finally {
      setReindexing(false);
    }
  };

  // Fase 75-05: seleção em lote por document_group_id
  const toggleSelectGroup = (groupId: string) => {
    setSelectedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };
  const clearGroupSelection = () => setSelectedGroups(new Set());

  // Bulk delete: apaga TODOS os chunks dos documentos selecionados (por document_group_id)
  const handleBulkDeleteKB = async () => {
    const groups = Array.from(selectedGroups);
    if (groups.length === 0) return;
    const { error } = await supabase
      .from('knowledge_base_crmecoup')
      .delete()
      .in('document_group_id', groups)
      .eq('org_id', currentOrganization!.id);
    if (error) {
      toast.error('Erro ao excluir: ' + error.message);
    } else {
      toast.success(`${groups.length} documento(s) excluído(s) (com seus chunks).`);
      clearGroupSelection();
      loadEntries();
    }
  };

  // Adicionar documento manual
  const handleAddManual = async () => {
    if (!currentOrganization?.id || !manualTitle || !manualContent) {
      toast.error('Preencha título e conteúdo');
      return;
    }

    setIsLoading(true);
    try {
      // Parse metadata if provided
      let metadata = {};
      if (manualMetadata.trim()) {
        try {
          metadata = JSON.parse(manualMetadata);
        } catch {
          toast.error('Metadata deve ser um JSON válido');
          setIsLoading(false);
          return;
        }
      }

      // Call Edge Function to generate embedding
      const { error: functionError } = await supabase.functions.invoke(
        'ai-embeddings',
        {
          body: {
            org_id: currentOrganization!.id,
            text: manualContent,
            save_to_knowledge_base: true,
            title: manualTitle,
            source_type: 'manual',
            metadata,
          },
        }
      );

      if (functionError) throw functionError;

      toast.success('Documento adicionado com sucesso!');
      setManualTitle('');
      setManualContent('');
      setManualMetadata('');
      loadEntries();
    } catch (error: any) {
      console.error('Error adding manual document:', error);
      toast.error(error.message || 'Erro ao adicionar documento');
    } finally {
      setIsLoading(false);
    }
  };

  // Adicionar via URL
  const handleAddUrl = async () => {
    if (!currentOrganization?.id || !urlInput || !urlTitle) {
      toast.error('Preencha URL e título');
      return;
    }

    setIsLoading(true);
    try {
      // Fase 75-02: import real de URL via edge function kb-import-url (SSRF guard + scraping)
      const { data, error } = await supabase.functions.invoke('kb-import-url', {
        body: { url: urlInput, title: urlTitle, orgId: currentOrganization!.id },
      });
      if (error || data?.success === false) {
        throw new Error(error?.message || data?.error || 'Falha ao importar URL');
      }
      toast.success('Conteúdo da URL importado para a base de conhecimento.');
      setUrlInput('');
      setUrlTitle('');
      loadEntries();
    } catch (error: any) {
      console.error('Error adding URL:', error);
      toast.error(error.message || 'Erro ao adicionar URL');
    } finally {
      setIsLoading(false);
    }
  };

  // Upload de arquivo
  const handleFileUpload = async () => {
    if (!currentOrganization?.id || !selectedFile) {
      toast.error('Selecione um arquivo');
      return;
    }

    // SEC-023: Validate file upload before processing
    const validation = validateFileUpload(selectedFile, KNOWLEDGE_BASE_FILE_OPTIONS);
    if (!validation.valid) {
      toast.error(validation.error || 'Arquivo invalido');
      return;
    }

    setIsLoading(true);
    try {
      // 1. Upload do arquivo para Supabase Storage
      const fileName = `${Date.now()}_${selectedFile.name}`;
      const filePath = `${currentOrganization!.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('knowledge-base-files')
        .upload(filePath, selectedFile, {
          cacheControl: '3600',
          upsert: false,
        });

      if (uploadError) throw uploadError;

      // 2. Obter signed URL para processar o documento (bucket privado — Fase 68-05 IA-26)
      const { data: signedData, error: signedError } = await supabase.storage
        .from('knowledge-base-files')
        .createSignedUrl(filePath, 3600);

      if (signedError || !signedData?.signedUrl) throw signedError || new Error('Falha ao gerar URL de acesso');

      // 3. Processar documento via Edge Function
      const { data: functionData, error: functionError } = await supabase.functions.invoke(
        'process-document',
        {
          body: {
            fileUrl: signedData.signedUrl,
            fileName: selectedFile.name,
            orgId: currentOrganization!.id,
            sourceType: 'file',
            metadata: {
              originalFileName: selectedFile.name,
              fileSize: selectedFile.size,
              fileType: selectedFile.type,
              // Fase 68-05: armazenar storage path para permitir delete completo
              storage_path: filePath,
            },
          },
        }
      );

      if (functionError) {
        // FunctionsHttpError esconde o body; ler o JSON real do 4xx (ex.: 422 'PDF invalido ou corrompido')
        let realMessage = functionError.message;
        try {
          const ctx: any = (functionError as any).context;
          if (ctx && typeof ctx.json === 'function') {
            const body = await ctx.json();
            if (body?.error) realMessage = body.error;
          }
        } catch { /* mantém a mensagem padrão */ }
        throw new Error(realMessage);
      }

      if (functionData && functionData.success === false) {
        throw new Error(functionData.error || 'Falha ao processar documento');
      }

      toast.success(
        `Arquivo processado: ${functionData?.extracted_length ?? '?'} caracteres extraídos e indexados.`
      );
      setSelectedFile(null);
      loadEntries();
    } catch (error: any) {
      console.error('Error uploading file:', error);
      toast.error(error.message || 'Erro ao fazer upload');
    } finally {
      setIsLoading(false);
    }
  };

  // Deletar documento
  const handleDelete = async (id: string) => {
    if (
      !(await confirm({
        title: "Remover documento",
        description: "Tem certeza que deseja remover este documento da base de conhecimento?",
        confirmText: "Remover",
        destructive: true,
      }))
    )
      return;

    // Fase 68-05 IA-26: buscar storage_path antes de deletar a row
    const entry = entries.find((e) => e.id === id);
    const storagePath: string | undefined = (entry?.metadata_json as any)?.storage_path;

    const { error } = await supabase
      .from('knowledge_base_crmecoup')
      .delete()
      .eq('id', id);

    if (error) {
      toast.error('Erro ao remover documento');
      return;
    }

    // Remover arquivo do storage (se existir — docs manuais/URL não têm arquivo)
    if (storagePath) {
      const { error: storageErr } = await supabase.storage
        .from('knowledge-base-files')
        .remove([storagePath]);
      if (storageErr) {
        console.warn('Arquivo removido do DB mas falha ao limpar storage:', storageErr.message);
      }
    }

    toast.success('Documento removido');
    loadEntries();
  };

  // Buscar na base de conhecimento
  const handleSearch = async () => {
    if (!currentOrganization?.id || !searchQuery.trim()) {
      toast.error('Digite uma busca');
      return;
    }

    setIsSearching(true);
    try {
      const { data: functionData, error: functionError } = await supabase.functions.invoke(
        'ai-knowledge-search',
        {
          body: {
            org_id: currentOrganization!.id,
            query: searchQuery,
            match_threshold: 0.5,
            match_count: 10,
          },
        }
      );

      if (functionError) throw functionError;

      setSearchResults(functionData.results || []);
      toast.success(`Encontrados ${functionData.results?.length || 0} documentos relevantes`);
    } catch (error: any) {
      console.error('Error searching knowledge base:', error);
      toast.error(error.message || 'Erro ao buscar');
    } finally {
      setIsSearching(false);
    }
  };

  const getSourceIcon = (sourceType: string) => {
    switch (sourceType) {
      case 'file':
        return <Upload className="h-4 w-4" />;
      case 'url':
        return <LinkIcon className="h-4 w-4" />;
      default:
        return <FileText className="h-4 w-4" />;
    }
  };

  const getSourceTokenClasses = (sourceType: string) => {
    switch (sourceType) {
      case 'file':
        return 'bg-info/15 text-info border border-info/30';
      case 'url':
        return 'bg-success/15 text-success border border-success/30';
      default:
        return 'bg-muted text-muted-foreground border border-border/40';
    }
  };

  return (
    <AppLayout title="Base de Conhecimento">
      <div className="flex-1 space-y-6 p-8">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <BookOpen className="h-6 w-6 text-primary" />
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">Base de Conhecimento</h1>
          </div>
          <p className="text-sm text-muted-foreground tracking-tight">
            Gerencie documentos e informações que os agentes AI podem usar para responder perguntas
          </p>
        </div>

        <Tabs defaultValue="documents" className="space-y-6">
          <TabsList>
            <TabsTrigger value="documents">
              <FileText className="h-4 w-4 mr-2" />
              Documentos
            </TabsTrigger>
            <TabsTrigger value="add">
              <Plus className="h-4 w-4 mr-2" />
              Adicionar
            </TabsTrigger>
            <TabsTrigger value="search">
              <Search className="h-4 w-4 mr-2" />
              Testar busca
            </TabsTrigger>
          </TabsList>

          {/* Tab: Documentos */}
          <TabsContent value="documents" className="space-y-6">
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-base tracking-tight">Documentos na base</div>
                    <p className="text-xs text-muted-foreground font-mono tabular-nums">
                      // {totalCount} documento(s) indexado(s) com embeddings
                    </p>
                  </div>
                  {/* Fase 75-02: re-indexar ao trocar embedding_model */}
                  <Button variant="outline" size="sm" onClick={handleReindex} disabled={reindexing}>
                    {reindexing ? 'Re-indexando...' : 'Re-indexar'}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {entries.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground font-mono text-sm">
                      // Nenhum documento encontrado. Adicione documentos na aba "Adicionar".
                    </div>
                  ) : (
                    <>
                    {/* Fase 75-05: barra de ações em lote (por documento/grupo de chunks) */}
                    {selectedGroups.size > 0 && (
                      <div className="mb-3 flex items-center gap-2 rounded-md border bg-muted/40 p-2">
                        <span className="text-sm font-medium">{selectedGroups.size} selecionado(s)</span>
                        <div className="flex-1" />
                        <Button variant="destructive" size="sm" onClick={handleBulkDeleteKB}>Excluir</Button>
                        <Button variant="ghost" size="sm" onClick={clearGroupSelection}>Limpar</Button>
                      </div>
                    )}
                    {entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start justify-between p-4 border border-border/50 rounded-md bg-card/40 hover:bg-accent/40 transition-colors"
                      >
                        <div className="flex items-start gap-4 flex-1 min-w-0">
                          <div className="pt-1">
                            <Checkbox
                              checked={selectedGroups.has((entry as { document_group_id?: string }).document_group_id || entry.id)}
                              onCheckedChange={() => toggleSelectGroup((entry as { document_group_id?: string }).document_group_id || entry.id)}
                              aria-label={`Selecionar ${entry.title}`}
                            />
                          </div>
                          <div className="mt-1 text-muted-foreground">{getSourceIcon(entry.source_type)}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <h4 className="text-foreground tracking-tight truncate">{entry.title}</h4>
                              <span className={`badge-uppercase ${getSourceTokenClasses(entry.source_type)}`}>
                                {entry.source_type}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground line-clamp-2 mb-2">
                              {entry.content}
                            </p>
                            <div className="flex items-center gap-4 text-[11px] text-muted-foreground font-mono">
                              <span>
                                Criado{' '}
                                {formatDistanceToNow(new Date(entry.created_at), {
                                  addSuffix: true,
                                  locale: ptBR,
                                })}
                              </span>
                              {entry.source_reference && (
                                <span className="flex items-center gap-1 truncate">
                                  <ExternalLink className="h-3 w-3" />
                                  {entry.source_reference}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(entry.id)}
                          aria-label="Remover documento"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                    {/* Fase 75-05: controles de paginação */}
                    {totalCount > KB_PAGE_SIZE && (
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-sm text-muted-foreground">
                          {page * KB_PAGE_SIZE + 1}–{Math.min((page + 1) * KB_PAGE_SIZE, totalCount)} de {totalCount}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
                            Anterior
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={(page + 1) * KB_PAGE_SIZE >= totalCount}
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
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab: Adicionar */}
          <TabsContent value="add" className="space-y-6">
            {/* Manual Entry */}
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <FileText className="h-5 w-5 text-primary" />
                  Adicionar manualmente
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Digite o conteúdo diretamente (recomendado para começar)
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Título *</Label>
                  <Input
                    placeholder="> Ex: como funciona o sistema de automação?"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Conteúdo *</Label>
                  <Textarea
                    placeholder="> Digite o conteúdo completo do documento..."
                    rows={8}
                    value={manualContent}
                    onChange={(e) => setManualContent(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground font-mono">
                    // Máximo 8000 caracteres. Texto convertido em embedding para busca semântica.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Metadata (JSON, opcional)</Label>
                  <Textarea
                    placeholder='{"tags": ["automacao", "tutorial"], "author": "joao"}'
                    rows={3}
                    value={manualMetadata}
                    onChange={(e) => setManualMetadata(e.target.value)}
                    className="font-mono text-sm"
                  />
                </div>

                <Button onClick={handleAddManual} disabled={isLoading || !manualTitle || !manualContent}>
                  {isLoading ? 'Processando...' : 'Adicionar documento'}
                </Button>
              </CardContent>
            </Card>

            {/* URL Import */}
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <LinkIcon className="h-5 w-5 text-info" />
                  Importar de URL
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Extrair conteúdo de uma página web (em desenvolvimento)
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">URL</Label>
                  <Input
                    type="url"
                    placeholder="> https://example.com/documentacao"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    disabled
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Título</Label>
                  <Input
                    placeholder="> Título do documento"
                    value={urlTitle}
                    onChange={(e) => setUrlTitle(e.target.value)}
                    disabled
                  />
                </div>

                <Button onClick={handleAddUrl} disabled>
                  Importar URL (em breve)
                </Button>
              </CardContent>
            </Card>

            {/* File Upload */}
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <Upload className="h-5 w-5 text-warning" />
                  Upload de arquivo
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Suporta PDF e TXT. DOCX em breve.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">Arquivo</Label>
                  <Input
                    type="file"
                    accept=".pdf,.txt,.docx"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  />
                  {selectedFile && (
                    <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
                      // {selectedFile.name} ({Math.round(selectedFile.size / 1024)} kb)
                    </p>
                  )}
                </div>

                <Button onClick={handleFileUpload} disabled={isLoading || !selectedFile}>
                  {isLoading ? 'Processando...' : 'Upload e processar'}
                </Button>
                <p className="text-[11px] text-muted-foreground mt-2 font-mono">
                  // Suporta PDF e TXT. DOCX em breve.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab: Testar Busca */}
          <TabsContent value="search" className="space-y-6">
            <Card variant="hud">
              <CardHeader>
                <div className="flex items-center gap-2 text-base tracking-tight">
                  <Brain className="h-5 w-5 text-primary" />
                  Testar busca semântica
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  // Teste como o sistema encontra documentos relevantes para uma pergunta
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-2">
                  <Input
                    placeholder="> Digite uma pergunta ou termo de busca..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  />
                  <Button onClick={handleSearch} disabled={isSearching || !searchQuery.trim()}>
                    <Search className="h-4 w-4 mr-2" />
                    {isSearching ? 'Buscando...' : 'Buscar'}
                  </Button>
                </div>

                {searchResults.length > 0 && (
                  <div className="space-y-3 mt-4">
                    <h3 className="text-[11px] uppercase tracking-[0.12em] font-mono text-muted-foreground">
                      Resultados ({searchResults.length})
                    </h3>
                    {searchResults.map((result, index) => (
                      <div key={index} className="p-4 border border-border/50 rounded-md bg-card/40 hover:bg-accent/40 transition-colors">
                        <div className="flex items-start justify-between mb-2 gap-2">
                          <h4 className="text-foreground tracking-tight truncate">{result.title}</h4>
                          <span className="badge-uppercase bg-primary/15 text-primary-accessible border border-primary/30 font-mono tabular-nums shrink-0">
                            {Math.round(result.similarity * 100)}% similar
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground line-clamp-3">
                          {result.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
      {ConfirmDialog}
    </AppLayout>
  );
}
