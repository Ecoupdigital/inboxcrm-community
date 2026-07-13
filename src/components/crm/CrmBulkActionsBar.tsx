/**
 * CrmBulkActionsBar — barra de ações em lote para deals selecionados.
 *
 * Bulk excluir: usa useUndoableAction (adia o DELETE por 10s).
 * UX: ao clicar em Excluir, remove otimisticamente do cache React Query,
 * exibe toast com Desfazer. Se desfizer dentro de 10s, re-adiciona os deals
 * ao cache. Se não desfizer, persiste o DELETE no banco.
 *
 * Bulk taggear: upsert em deal_tags_crmecoup com org_id (PK deal_id,tag_id denorm).
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useDeals } from '@/hooks/useDeals';
import { useUndoableAction } from '@/hooks/useUndoableAction';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { X, MoveRight, UserCheck, Tag, Trash2, ArrowRightLeft } from 'lucide-react';
import type { Member } from '@/hooks/useMembers';
import { MoveDealsDialog } from './MoveDealsDialog';

interface Stage {
  id: string;
  name: string;
}

interface CrmBulkActionsBarProps {
  selectedIds: string[];
  onClear: () => void;
  stages: Stage[];
  members: Member[];
  tags: { id: string; name: string; color?: string }[];
  /** Fase 89: pipeline atual (pré-seleção do dialog de mover entre pipelines). */
  currentPipelineId?: string;
}

export function CrmBulkActionsBar({
  selectedIds,
  onClear,
  stages,
  members,
  tags,
  currentPipelineId,
}: CrmBulkActionsBarProps) {
  const { toast } = useToast();
  const { updateDeal, moveDeal } = useDeals();
  const { run } = useUndoableAction();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  const [moving, setMoving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [tagging, setTagging] = useState(false);
  // Fase 89: dialog de mover pra OUTRO pipeline (o Select acima só cobre o atual)
  const [movePipelineOpen, setMovePipelineOpen] = useState(false);

  // ── Mover estágio ──────────────────────────────────────────────────────────
  const handleBulkMove = async (stageId: string) => {
    if (!stageId) return;
    setMoving(true);
    try {
      await Promise.all(selectedIds.map((id) => moveDeal(id, stageId)));
      const stageName = stages.find((s) => s.id === stageId)?.name ?? 'novo estágio';
      toast({
        title: `${selectedIds.length} deal(s) movidos`,
        description: `Movidos para "${stageName}".`,
      });
      onClear();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao mover deals',
        description: String(err),
      });
    } finally {
      setMoving(false);
    }
  };

  // ── Atribuir responsável ───────────────────────────────────────────────────
  const handleBulkAssign = async (userId: string) => {
    setAssigning(true);
    try {
      const assigneeId = userId === '__none__' ? null : userId;
      await Promise.all(
        selectedIds.map((id) => updateDeal(id, { assignee_id: assigneeId ?? undefined }))
      );
      const memberName =
        userId === '__none__'
          ? 'sem responsável'
          : (members.find((m) => m.user_id === userId)?.nome ?? 'responsável');
      toast({
        title: `${selectedIds.length} deal(s) atribuídos`,
        description: `Atribuídos para "${memberName}".`,
      });
      onClear();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao atribuir deals',
        description: String(err),
      });
    } finally {
      setAssigning(false);
    }
  };

  // ── Taggear ────────────────────────────────────────────────────────────────
  const handleBulkTag = async (tagId: string) => {
    if (!tagId || !orgId) return;
    setTagging(true);
    try {
      const { error } = await supabase
        .from('deal_tags_crmecoup')
        .upsert(
          selectedIds.map((deal_id) => ({ deal_id, tag_id: tagId, org_id: orgId })),
          { onConflict: 'deal_id,tag_id' }
        );
      if (error) throw error;

      // Invalidar cache de deal-tags para todos os deals selecionados
      selectedIds.forEach((id) => {
        queryClient.invalidateQueries({ queryKey: ['deal-tags', id] });
      });
      queryClient.invalidateQueries({ queryKey: ['tags-usage'] });

      const tagName = tags.find((t) => t.id === tagId)?.name ?? 'tag';
      toast({
        title: `Tag "${tagName}" adicionada`,
        description: `${selectedIds.length} deal(s) tagueados.`,
      });
      onClear();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Erro ao taggear deals',
        description: String(err),
      });
    } finally {
      setTagging(false);
    }
  };

  // ── Excluir com undo ───────────────────────────────────────────────────────
  const handleBulkDelete = () => {
    const ids = [...selectedIds];

    // Efeito otimista: remover do cache React Query imediatamente
    const queryKey = ['deals', orgId];
    const previousDeals = queryClient.getQueryData(queryKey);
    queryClient.setQueryData(queryKey, (old: unknown[]) =>
      (old ?? []).filter((d) => !ids.includes((d as { id: string }).id))
    );

    onClear();

    run({
      message: `${ids.length} deal(s) excluído(s)`,
      windowMs: 10000,
      commit: async () => {
        const { error } = await supabase
          .from('deals_crmecoup')
          .delete()
          .in('id', ids);
        if (error) throw error;
        queryClient.invalidateQueries({ queryKey: ['deals'] });
      },
      onUndo: () => {
        // Reverter: restaurar deals no cache
        queryClient.setQueryData(queryKey, previousDeals);
      },
      onCommitError: (e) => {
        // Se o commit falhar, restaurar o estado anterior
        queryClient.setQueryData(queryKey, previousDeals);
        toast({
          variant: 'destructive',
          title: 'Erro ao excluir deals',
          description: String(e),
        });
      },
    });
  };

  if (selectedIds.length === 0) return null;

  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border/80 bg-background/95 backdrop-blur-sm shadow-medium"
      data-testid="crm-bulk-bar"
    >
      {/* Contagem + limpar */}
      <div className="flex items-center gap-2 pr-3 border-r border-border/60">
        <span className="text-sm font-medium tabular-nums">
          {selectedIds.length} selecionados
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0 text-muted-foreground"
          onClick={onClear}
          aria-label="Limpar seleção"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* Mover estágio */}
      <Select onValueChange={handleBulkMove} disabled={moving}>
        <SelectTrigger
          className="h-8 w-40 text-xs"
          data-testid="bulk-move"
        >
          <MoveRight className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
          <SelectValue placeholder="Mover para..." />
        </SelectTrigger>
        <SelectContent>
          {stages.map((s) => (
            <SelectItem key={s.id} value={s.id} className="text-xs">
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Fase 89: mover pra outro pipeline (cascata pipeline→estágio) */}
      <Button
        variant="outline"
        size="sm"
        className="h-8 text-xs gap-1.5"
        onClick={() => setMovePipelineOpen(true)}
        data-testid="bulk-move-pipeline"
      >
        <ArrowRightLeft className="w-3.5 h-3.5" />
        Outro pipeline...
      </Button>
      <MoveDealsDialog
        open={movePipelineOpen}
        onOpenChange={setMovePipelineOpen}
        dealIds={selectedIds}
        currentPipelineId={currentPipelineId}
        onMoved={onClear}
      />

      {/* Atribuir responsável */}
      <Select onValueChange={handleBulkAssign} disabled={assigning}>
        <SelectTrigger
          className="h-8 w-40 text-xs"
          data-testid="bulk-assign"
        >
          <UserCheck className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
          <SelectValue placeholder="Atribuir..." />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="__none__" className="text-xs">
            Sem responsável
          </SelectItem>
          {members.map((m) => (
            <SelectItem key={m.user_id} value={m.user_id} className="text-xs">
              {m.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Taggear */}
      <Select onValueChange={handleBulkTag} disabled={tagging}>
        <SelectTrigger
          className="h-8 w-36 text-xs"
          data-testid="bulk-tag"
        >
          <Tag className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
          <SelectValue placeholder="Taggear..." />
        </SelectTrigger>
        <SelectContent>
          {tags.map((t) => (
            <SelectItem key={t.id} value={t.id} className="text-xs">
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Excluir */}
      <Button
        variant="destructive"
        size="sm"
        className="h-8 text-xs gap-1.5"
        onClick={handleBulkDelete}
        data-testid="bulk-delete"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Excluir
      </Button>
    </div>
  );
}
