/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface WaclTemplate {
  id: string;
  org_id: string;
  channel_id: string;
  meta_template_id: string;
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'DISABLED' | 'PAUSED';
  components: Array<{
    type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS' | 'CAROUSEL';
    format?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
    text?: string;
    buttons?: Array<{ type: string; text: string; url?: string; phone_number?: string }>;
    example?: Record<string, unknown>;
    // Fase 96-02: cards do CAROUSEL (media card carousel, só MARKETING).
    cards?: Array<{
      components: Array<{
        type: string;
        format?: string;
        text?: string;
        buttons?: Array<{ type: string; text?: string; url?: string; phone_number?: string }>;
        example?: Record<string, unknown>;
      }>;
    }>;
  }>;
  variable_count: number;
  variable_names: string[];
  rejection_reason: string | null;
  last_synced_at: string;
  updated_at: string;
}

export function useWhatsAppCloudTemplates(channelId?: string) {
  const [templates, setTemplates] = useState<WaclTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    if (!currentOrganization?.id) return;
    try {
      setLoading(true);
      let query = supabase
        .from('whatsapp_cloud_templates_crmecoup')
        .select('*')
        .eq('org_id', currentOrganization.id)
        .order('updated_at', { ascending: false });
      if (channelId) query = query.eq('channel_id', channelId);
      const { data, error: err } = await query;
      if (err) throw err;
      if (aliveRef.current) setTemplates((data || []) as unknown as WaclTemplate[]);
    } catch (e: any) {
      if (aliveRef.current) setError(e?.message || String(e));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [currentOrganization?.id, channelId]);

  useEffect(() => {
    load();
  }, [load]);

  const approved = templates.filter((t) => t.status === 'APPROVED');

  return { templates, approved, loading, error, refetch: load };
}
