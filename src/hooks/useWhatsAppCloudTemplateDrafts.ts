import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import type { SerializableBuilderState } from '@/lib/wacl-template-builder';

// whatsapp_cloud_template_drafts_crmecoup ainda não está nos tipos gerados
// (migration owner-gated, Fase 98) — cast pontual (padrão other hooks).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

export interface WaclTemplateDraft {
  id: string;
  org_id: string;
  channel_id: string;
  created_by: string | null;
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  builder_state: SerializableBuilderState;
  schema_version: number;
  created_at: string;
  updated_at: string;
}

export interface SaveDraftInput {
  id?: string;
  channel_id: string;
  name: string;
  language: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  builder_state: SerializableBuilderState;
}

const DRAFT_SELECT =
  'id, org_id, channel_id, created_by, name, language, category, builder_state, schema_version, created_at, updated_at';
const CURRENT_SCHEMA_VERSION = 1;

export function useWhatsAppCloudTemplateDrafts(channelId?: string) {
  const [drafts, setDrafts] = useState<WaclTemplateDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const load = useCallback(async () => {
    if (!currentOrganization?.id) return;
    try {
      setLoading(true);
      let query = db
        .from('whatsapp_cloud_template_drafts_crmecoup')
        .select(DRAFT_SELECT)
        .eq('org_id', currentOrganization.id)
        .order('updated_at', { ascending: false });
      if (channelId) query = query.eq('channel_id', channelId);
      const { data, error: err } = await query;
      if (err) throw err;
      if (aliveRef.current) setDrafts((data || []) as WaclTemplateDraft[]);
    } catch (e) {
      if (aliveRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [currentOrganization?.id, channelId]);

  useEffect(() => { load(); }, [load]);

  const saveDraft = useCallback(async (input: SaveDraftInput): Promise<WaclTemplateDraft> => {
    if (!currentOrganization?.id) throw new Error('Organização não carregada');
    if (input.id) {
      const { data, error: err } = await db
        .from('whatsapp_cloud_template_drafts_crmecoup')
        .update({
          name: input.name,
          language: input.language,
          category: input.category,
          builder_state: input.builder_state,
          schema_version: CURRENT_SCHEMA_VERSION,
        })
        .eq('id', input.id)
        .select(DRAFT_SELECT)
        .single();
      if (err) throw err;
      const row = data as WaclTemplateDraft;
      setDrafts((prev) => [row, ...prev.filter((d) => d.id !== row.id)]);
      return row;
    }
    const { data, error: err } = await db
      .from('whatsapp_cloud_template_drafts_crmecoup')
      .insert({
        org_id: currentOrganization.id,
        channel_id: input.channel_id,
        created_by: user?.id ?? null,
        name: input.name,
        language: input.language,
        category: input.category,
        builder_state: input.builder_state,
        schema_version: CURRENT_SCHEMA_VERSION,
      })
      .select(DRAFT_SELECT)
      .single();
    if (err) throw err;
    const row = data as WaclTemplateDraft;
    setDrafts((prev) => [row, ...prev]);
    return row;
  }, [currentOrganization?.id, user?.id]);

  const deleteDraft = useCallback(async (id: string) => {
    const { error: err } = await db.from('whatsapp_cloud_template_drafts_crmecoup').delete().eq('id', id);
    if (err) throw err;
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  }, []);

  // RV-003 (PLANNING-AUDIT): sem getDraft aqui — consumidor (98-02) faz drafts.find(id) direto.
  return { drafts, loading, error, refetch: load, saveDraft, deleteDraft };
}
