import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface GupshupTemplate {
  id: string;
  gupshup_template_id: string;
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'PAUSED' | 'FLAGGED' | 'DISABLED';
  components_json: Record<string, unknown>;
  quality_rating: string | null;
  last_synced_at: string;
}

export function useGupshupTemplates(
  channelId: string | null,
  options?: { onlyApproved?: boolean }
) {
  return useQuery({
    queryKey: ['gupshup-templates', channelId, options?.onlyApproved ?? false],
    enabled: !!channelId,
    queryFn: async (): Promise<GupshupTemplate[]> => {
      if (!channelId) return [];
      let q = supabase
        .from('gupshup_templates_crmecoup')
        .select('id, gupshup_template_id, name, language, category, status, components_json, quality_rating, last_synced_at')
        .eq('channel_id', channelId)
        .order('name');
      if (options?.onlyApproved) q = q.eq('status', 'APPROVED');
      const { data, error } = await q;
      if (error) throw error;
      return (data || []) as GupshupTemplate[];
    },
    staleTime: 60_000,
  });
}

export async function syncGupshupTemplates(channelId: string) {
  const { data, error } = await supabase.functions.invoke('gupshup-templates-sync', {
    body: { channel_id: channelId },
  });
  if (error) throw error;
  return data as {
    ok: boolean;
    synced: number;
    skipped: number;
    total_received: number;
    status_breakdown?: Record<string, number>;
    source?: 'partner' | 'app_api';
  };
}

export function useGupshupSyncTemplates() {
  return syncGupshupTemplates;
}

/** Submete um novo template pro Gupshup (fila de aprovação Meta). Não persiste local — aparece no sync depois. */
export async function createGupshupTemplate(
  channelId: string,
  payload: Record<string, unknown>,
) {
  const { data, error } = await supabase.functions.invoke('gupshup-template-create', {
    body: { channel_id: channelId, ...payload },
  });
  if (error) {
    // FunctionsHttpError esconde o body do 4xx; ler o JSON real (padrão do repo).
    let message = error.message || 'Erro ao criar template';
    let providerRaw: unknown = null;
    try {
      const ctx = (error as { context?: { json?: () => Promise<Record<string, unknown>> } }).context;
      if (ctx?.json) {
        const body = await ctx.json();
        if (body?.error) message = String(body.error);
        providerRaw = body?.attempts ?? body;
      }
    } catch { /* mantém a mensagem padrão */ }
    throw Object.assign(new Error(message), { providerRaw });
  }
  return data as { success: boolean; elementName: string; provider_raw: unknown; attempts: unknown[] };
}

/** Exclui um template no Gupshup e remove a linha local. */
export async function deleteGupshupTemplate(channelId: string, templateId: string) {
  const { data, error } = await supabase.functions.invoke('gupshup-template-delete', {
    body: { channel_id: channelId, template_id: templateId },
  });
  if (error) {
    let message = error.message || 'Erro ao excluir template';
    try {
      const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
      if (ctx?.json) {
        const body = await ctx.json();
        if (body?.error) message = body.error;
      }
    } catch { /* mantém a mensagem padrão */ }
    throw new Error(message);
  }
  return data as { success: boolean; name: string };
}
