import { useState, useMemo, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Loader2, RefreshCw, Send } from 'lucide-react';
import {
  useGupshupTemplates,
  syncGupshupTemplates,
} from '@/hooks/useGupshupTemplates';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import {
  extractParamCount,
  extractTemplateBody,
  extractTemplateSample,
  extractSampleValues,
} from '@/lib/gupshup-utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channelId: string;
  conversationId: string;
  toPhone: string;
  onSent?: () => void;
}

/**
 * Renderiza o corpo do template com os {{N}} substituídos ao vivo: valor preenchido
 * aparece destacado; vazio vira um chip com o número da variável (mapeia com o input
 * "Variável N" abaixo). Deixa claro ONDE cada variável entra na mensagem.
 */
function renderTemplatePreview(body: string, params: string[]) {
  const parts = body.split(/(\{\{\d+\}\})/g);
  return parts.map((part, idx) => {
    const m = part.match(/^\{\{(\d+)\}\}$/);
    if (!m) return <span key={idx}>{part}</span>;
    const n = Number(m[1]);
    const val = (params[n - 1] || '').trim();
    if (val) {
      return (
        <span key={idx} className="rounded bg-primary/15 text-primary px-1 font-medium">
          {val}
        </span>
      );
    }
    return (
      <span
        key={idx}
        className="inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] rounded-full bg-amber-500/25 text-amber-700 dark:text-amber-300 px-1 text-xs font-semibold align-middle"
        title={`variável ${n} (ainda não preenchida)`}
      >
        {n}
      </span>
    );
  });
}

export function GupshupTemplatePicker({
  open,
  onOpenChange,
  channelId,
  conversationId,
  toPhone,
  onSent,
}: Props) {
  const { toast } = useToast();
  const {
    data: templates,
    isLoading,
    refetch,
  } = useGupshupTemplates(channelId, { onlyApproved: true });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterLanguage, setFilterLanguage] = useState<string>('all');
  const [params, setParams] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Reset state ao fechar dialog
  useEffect(() => {
    if (!open) {
      setSelectedId(null);
      setParams([]);
      setFilterCategory('all');
      setFilterLanguage('all');
    }
  }, [open]);

  const filtered = useMemo(() => {
    return (templates || []).filter((t) => {
      if (filterCategory !== 'all' && t.category !== filterCategory) return false;
      if (filterLanguage !== 'all' && t.language !== filterLanguage) return false;
      return true;
    });
  }, [templates, filterCategory, filterLanguage]);

  const selected = useMemo(
    () => templates?.find((t) => t.id === selectedId) || null,
    [templates, selectedId],
  );
  const paramCount = selected ? extractParamCount(selected.components_json) : 0;

  // Corpo do template + exemplos por variável (dão contexto: onde cada {{N}} entra
  // na mensagem e um exemplo do que preencher).
  const templateBody = useMemo(
    () => (selected ? extractTemplateBody(selected.components_json) : ''),
    [selected],
  );
  const sampleValues = useMemo(() => {
    if (!selected) return [];
    return extractSampleValues(templateBody, extractTemplateSample(selected.components_json));
  }, [selected, templateBody]);

  const languages = useMemo(
    () => Array.from(new Set((templates || []).map((t) => t.language))).sort(),
    [templates],
  );

  function handleSelect(id: string) {
    setSelectedId(id);
    const tmpl = templates?.find((t) => t.id === id);
    if (tmpl) {
      const count = extractParamCount(tmpl.components_json);
      setParams(new Array(count).fill(''));
    } else {
      setParams([]);
    }
  }

  async function handleSync() {
    setSyncing(true);
    try {
      const result = await syncGupshupTemplates(channelId);
      await refetch();
      toast({
        title: 'Templates sincronizados',
        description: `${result?.synced ?? 0} sincronizados, ${result?.skipped ?? 0} ignorados`,
      });
    } catch (e) {
      toast({
        title: 'Erro ao sincronizar',
        description: (e as Error).message,
        variant: 'destructive',
      });
    } finally {
      setSyncing(false);
    }
  }

  async function handleSend() {
    if (!selected) return;
    if (params.some((p) => !p.trim())) {
      toast({
        title: 'Preencha todos os parametros',
        variant: 'destructive',
      });
      return;
    }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke('gupshup-template-send', {
        body: {
          channel_id: channelId,
          conversation_id: conversationId,
          to: toPhone.replace(/\D/g, ''),
          template_id: selected.id,
          params,
        },
      });
      if (error) {
        const errPayload = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
        throw new Error(
          (errPayload.error as string) || error.message || 'Erro ao enviar template',
        );
      }
      toast({ title: 'Template enviado' });
      onSent?.();
      onOpenChange(false);
    } catch (e) {
      toast({
        title: 'Erro ao enviar template',
        description: (e as Error).message,
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="tracking-tight">enviar template gupshup</DialogTitle>
          <DialogDescription>
            janela 24h expirada. selecione um template aprovado para iniciar a conversa.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Filtros + sync */}
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <Label htmlFor="gs-filter-category">categoria</Label>
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger id="gs-filter-category" aria-label="filtrar por categoria">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">todas</SelectItem>
                  <SelectItem value="MARKETING">marketing</SelectItem>
                  <SelectItem value="UTILITY">utility</SelectItem>
                  <SelectItem value="AUTHENTICATION">authentication</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1">
              <Label htmlFor="gs-filter-language">idioma</Label>
              <Select value={filterLanguage} onValueChange={setFilterLanguage}>
                <SelectTrigger id="gs-filter-language" aria-label="filtrar por idioma">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">todos</SelectItem>
                  {languages.map((l) => (
                    <SelectItem key={l} value={l}>
                      {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSync}
              disabled={syncing}
              aria-label="sincronizar templates do gupshup"
              title="sincronizar templates"
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </Button>
          </div>

          {/* Lista de templates */}
          <div
            className="max-h-64 overflow-auto border rounded-md"
            role="listbox"
            aria-label="templates aprovados"
          >
            {isLoading && (
              <p className="p-4 text-center text-sm text-muted-foreground">
                carregando templates...
              </p>
            )}
            {!isLoading && filtered.length === 0 && (
              <p className="p-4 text-center text-sm text-muted-foreground">
                nenhum template approved encontrado. clique em sincronizar.
              </p>
            )}
            {!isLoading &&
              filtered.map((t) => {
                const isSelected = selectedId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(t.id)}
                    className={`w-full text-left p-3 border-b last:border-b-0 hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none ${
                      isSelected ? 'bg-muted' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{t.name}</span>
                      <div className="flex gap-1 flex-shrink-0">
                        <Badge variant="outline" className="text-xs">
                          {t.language}
                        </Badge>
                        <Badge variant="secondary" className="text-xs">
                          {t.category.toLowerCase()}
                        </Badge>
                      </div>
                    </div>
                  </button>
                );
              })}
          </div>

          {/* Pré-visualização: corpo do template com as variáveis no lugar.
              Mostra ONDE cada {{N}} entra e preenche ao vivo conforme o usuário digita. */}
          {selected && templateBody && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">pré-visualização da mensagem</Label>
              <div className="rounded-md border bg-muted/40 p-3 text-sm whitespace-pre-wrap leading-relaxed">
                {renderTemplatePreview(templateBody, params)}
              </div>
            </div>
          )}

          {/* Form de params */}
          {selected && paramCount > 0 && (
            <div className="space-y-2">
              <Label>preencha as variáveis ({paramCount})</Label>
              <div className="space-y-3">
                {Array.from({ length: paramCount }).map((_, i) => {
                  const n = i + 1;
                  const sample = sampleValues[i];
                  return (
                    <div key={i} className="space-y-1">
                      <Label
                        htmlFor={`gs-param-${i}`}
                        className="text-xs flex items-center gap-1.5"
                      >
                        <span className="inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] rounded-full bg-amber-500/25 text-amber-700 dark:text-amber-300 text-xs font-semibold">
                          {n}
                        </span>
                        <span className="text-muted-foreground">
                          Variável {n}
                          {sample ? <> · exemplo: <span className="text-foreground">{sample}</span></> : null}
                        </span>
                      </Label>
                      <Input
                        id={`gs-param-${i}`}
                        value={params[i] || ''}
                        onChange={(e) =>
                          setParams((prev) => {
                            const next = [...prev];
                            next[i] = e.target.value;
                            return next;
                          })
                        }
                        placeholder={sample ? `ex: ${sample}` : `valor para a variável ${n}`}
                        aria-label={`variável ${n}${sample ? `, exemplo ${sample}` : ''}`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {selected && paramCount === 0 && (
            <p className="text-xs text-muted-foreground">
              este template nao possui parametros.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            cancelar
          </Button>
          <Button type="button" disabled={!selected || sending} onClick={handleSend}>
            {sending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
