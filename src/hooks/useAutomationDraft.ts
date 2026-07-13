import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface AutomationVersion {
  id: string;
  version: number;
  published_at: string;
  published_by: string | null;
}

// As RPCs/tabelas de draft (74-08) podem não estar no types.ts gerado; cast pontual local
// (não @ts-nocheck no arquivo). Tipagem dos retornos é feita manualmente abaixo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = supabase as any;

/**
 * Fase 77: envolve o backend de draft/publish/versionamento de automações (74-08).
 * - has_draft / active_version (estado), lista de versões publicadas.
 * - start_automation_draft / publish_automation_draft / revert_automation_version (RPCs).
 * Gated na UI pela flag `automation_draft_publish` (default OFF).
 */
export function useAutomationDraft(automationId: string | undefined, enabled = true) {
  const qc = useQueryClient();
  // `enabled` deve refletir a flag automation_draft_publish: orgs sem a flag (todas hoje)
  // não pagam as 2 queries — zero regressão de perf no editor para quem não usa o recurso.
  const on = enabled && !!automationId;

  const { data: status } = useQuery({
    queryKey: ['automation-draft-status', automationId],
    enabled: on,
    queryFn: async (): Promise<{ has_draft: boolean; active_version: number }> => {
      const { data, error } = await sb
        .from('automations_crmecoup')
        .select('has_draft, active_version')
        .eq('id', automationId)
        .single();
      if (error) throw error;
      return { has_draft: data?.has_draft ?? false, active_version: data?.active_version ?? 1 };
    },
  });

  const { data: versions = [] } = useQuery({
    queryKey: ['automation-versions', automationId],
    enabled: on,
    queryFn: async (): Promise<AutomationVersion[]> => {
      const { data, error } = await sb
        .from('automation_versions_crmecoup')
        .select('id, version, published_at, published_by')
        .eq('automation_id', automationId)
        .order('version', { ascending: false });
      if (error) throw error;
      return (data as AutomationVersion[]) || [];
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['automation-draft-status', automationId] });
    qc.invalidateQueries({ queryKey: ['automation-versions', automationId] });
  };

  /** Copia o fluxo ativo para o rascunho e abre o modo de edição. */
  const startDraft = async (): Promise<boolean> => {
    if (!automationId) return false;
    const { error } = await sb.rpc('start_automation_draft', { p_automation_id: automationId });
    if (error) return false;
    invalidate();
    return true;
  };

  /** Publica o rascunho (swap atômico draft->ativo). Retorna a nova versão ou null. */
  const publishDraft = async (): Promise<number | null> => {
    if (!automationId) return null;
    const { data, error } = await sb.rpc('publish_automation_draft', { p_automation_id: automationId });
    if (error) return null;
    invalidate();
    return typeof data === 'number' ? data : null;
  };

  /** Reverte o fluxo ativo para uma versão publicada. */
  const revertVersion = async (version: number): Promise<boolean> => {
    if (!automationId) return false;
    const { error } = await sb.rpc('revert_automation_version', { p_automation_id: automationId, p_version: version });
    if (error) return false;
    invalidate();
    return true;
  };

  return {
    hasDraft: status?.has_draft ?? false,
    activeVersion: status?.active_version ?? 1,
    versions,
    startDraft,
    publishDraft,
    revertVersion,
  };
}
