import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface OrgWebhook {
  id: string;
  url: string;
  event: string;
  is_active: boolean;
  created_at: string;
}

/** Eventos de saída suportados pelo dispatcher (dispatch-webhooks). */
export const WEBHOOK_EVENTS = [
  'contact.created',
  'contact.updated',
  'deal.created',
  'deal.updated',
  'deal.stage_changed',
  'message.received',
  'conversation.created',
] as const;

/**
 * Fase 76-08 (webhooks de saída): CRUD dos webhooks da org. RLS por org garante
 * isolamento. O envio é feito pela edge function dispatch-webhooks (SSRF guard).
 */
export function useOrgWebhooks() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const { data: webhooks = [], isLoading: loading } = useQuery({
    queryKey: ['org-webhooks', orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<OrgWebhook[]> => {
      const { data, error } = await supabase
        .from('org_webhooks_crmecoup')
        .select('id, url, event, is_active, created_at')
        .eq('org_id', orgId ?? '')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data as OrgWebhook[]) || [];
    },
  });

  const createWebhook = async (url: string, event: string): Promise<boolean> => {
    if (!orgId) return false;
    const { error } = await supabase
      .from('org_webhooks_crmecoup')
      .insert({ org_id: orgId, url, event, is_active: true });
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['org-webhooks', orgId] });
    return true;
  };

  const toggleWebhook = async (id: string, is_active: boolean): Promise<boolean> => {
    const { error } = await supabase
      .from('org_webhooks_crmecoup')
      .update({ is_active }).eq('id', id).eq('org_id', orgId ?? '');
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['org-webhooks', orgId] });
    return true;
  };

  const deleteWebhook = async (id: string): Promise<boolean> => {
    const { error } = await supabase
      .from('org_webhooks_crmecoup')
      .delete().eq('id', id).eq('org_id', orgId ?? '');
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['org-webhooks', orgId] });
    return true;
  };

  return { webhooks, loading, createWebhook, toggleWebhook, deleteWebhook };
}
