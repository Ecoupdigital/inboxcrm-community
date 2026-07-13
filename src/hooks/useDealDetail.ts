/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface DealDetail {
  id: string;
  title: string;
  value: number | null;
  stage_id: string;
  contact_id: string;
  assignee_id: string | null;
  created_at: string;
  updated_at: string;
  org_id: string;
  pipeline_id: string;
  intent: string | null;
  conversation_id: string | null;
  outcome?: 'open' | 'won' | 'lost';
  loss_reason_id?: string | null;
  closed_at?: string | null;
  contact: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    external_id: string | null;
    attributes_json: Record<string, unknown> | null;
    created_at: string;
    updated_at: string;
  } | null;
  stage: {
    id: string;
    name: string;
    position: number;
  } | null;
  pipeline: {
    id: string;
    name: string;
  } | null;
}

export interface DealTag {
  id: string;
  name: string;
  color: string | null;
}

export interface DealStage {
  id: string;
  name: string;
  position: number;
  pipeline_id: string;
}

export interface DealActivity {
  id: string;
  type: string;
  payload_json: Record<string, unknown> | null;
  created_at: string;
  org_id: string;
}

export function useDealDetail(dealId: string | null) {
  const [deal, setDeal] = useState<DealDetail | null>(null);
  const [tags, setTags] = useState<DealTag[]>([]);
  const [allTags, setAllTags] = useState<DealTag[]>([]);
  const [pipelineStages, setPipelineStages] = useState<DealStage[]>([]);
  const [activities, setActivities] = useState<DealActivity[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();

  const fetchDeal = useCallback(async () => {
    if (!dealId || !user?.id) return;

    try {
      setLoading(true);
      setError(null);

      const { data, error: fetchError } = await supabase
        .from('deals_crmecoup')
        .select(`
          *,
          contacts_crmecoup(id, name, email, phone, external_id, attributes_json, created_at, updated_at),
          stages_crmecoup(id, name, position),
          pipelines_crmecoup(id, name)
        `)
        .eq('id', dealId)
        .single();

      if (fetchError) throw fetchError;

      if (data) {
        setDeal({
          ...data,
          contact: (data as any).contacts_crmecoup || null,
          stage: (data as any).stages_crmecoup || null,
          pipeline: (data as any).pipelines_crmecoup || null,
        } as unknown as DealDetail);

        // Fetch pipeline stages
        if (data.pipeline_id) {
          const { data: stagesData } = await supabase
            .from('stages_crmecoup')
            .select('id, name, position, pipeline_id')
            .eq('pipeline_id', data.pipeline_id)
            .order('position', { ascending: true });

          setPipelineStages(stagesData || []);
        }

        // Fetch deal tags
        const { data: dealTagsData } = await supabase
          .from('deal_tags_crmecoup')
          .select('tag_id')
          .eq('deal_id', dealId);

        if (dealTagsData && dealTagsData.length > 0) {
          const tagIds = dealTagsData.map(dt => dt.tag_id);
          const { data: tagsData } = await supabase
            .from('tags_crmecoup')
            .select('id, name, color')
            .in('id', tagIds);

          setTags(tagsData || []);
        } else {
          setTags([]);
        }

        // Fetch all org tags for the tag selector - filtered by org
        const orgId = data.org_id || currentOrganization?.id;
        const allTagsQuery = supabase
          .from('tags_crmecoup')
          .select('id, name, color')
          .order('name');
        if (orgId) {
          const { data: allTagsData } = await allTagsQuery.eq('org_id', orgId);
          setAllTags(allTagsData || []);
        } else {
          const { data: allTagsData } = await allTagsQuery;
          setAllTags(allTagsData || []);
        }

        // Fetch activities filtered by deal
        const { data: activitiesData } = await supabase
          .from('activities_crmecoup')
          .select('*')
          .contains('payload_json', { deal_id: dealId })
          .order('created_at', { ascending: false })
          .limit(50);

        setActivities((activitiesData || []) as unknown as DealActivity[]);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao carregar detalhes do deal';
      setError(message);
      console.error('Error fetching deal detail:', err);
    } finally {
      setLoading(false);
    }
  }, [dealId, user?.id, currentOrganization?.id]);

  useEffect(() => {
    fetchDeal();
  }, [fetchDeal]);

  const updateDeal = useCallback(async (updates: Partial<Pick<DealDetail, 'title' | 'value' | 'stage_id' | 'assignee_id'>>) => {
    if (!dealId) return;

    try {
      setSaving(true);
      const { error: updateError } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', dealId);

      if (updateError) throw updateError;

      setDeal(prev => prev ? { ...prev, ...updates } : null);
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar deal';
      throw new Error(message);
    } finally {
      setSaving(false);
    }
  }, [dealId, queryClient]);

  const updateContact = useCallback(async (updates: Record<string, unknown>) => {
    if (!deal?.contact_id) return;

    try {
      setSaving(true);
      const { error: updateError } = await supabase
        .from('contacts_crmecoup')
        .update(updates)
        .eq('id', deal.contact_id);

      if (updateError) throw updateError;

      setDeal(prev => {
        if (!prev || !prev.contact) return prev;
        return {
          ...prev,
          contact: { ...prev.contact, ...updates } as DealDetail['contact'],
        };
      });
      queryClient.invalidateQueries({ queryKey: ['contacts'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar contato';
      throw new Error(message);
    } finally {
      setSaving(false);
    }
  }, [deal?.contact_id, queryClient]);

  const addTag = useCallback(async (tagId: string) => {
    if (!dealId) return;

    const orgId = deal?.org_id || currentOrganization?.id;
    if (!orgId) return; // sem org não insere (evita org_id undefined no insert)

    try {
      const { error: insertError } = await supabase
        .from('deal_tags_crmecoup')
        .insert({ deal_id: dealId, tag_id: tagId, org_id: orgId });

      if (insertError) throw insertError;

      const tag = allTags.find(t => t.id === tagId);
      if (tag) {
        setTags(prev => [...prev, tag]);
      }
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao adicionar tag';
      throw new Error(message);
    }
  }, [dealId, allTags, deal?.org_id, currentOrganization?.id, queryClient]);

  const removeTag = useCallback(async (tagId: string) => {
    if (!dealId) return;

    try {
      const { error: deleteError } = await supabase
        .from('deal_tags_crmecoup')
        .delete()
        .eq('deal_id', dealId)
        .eq('tag_id', tagId);

      if (deleteError) throw deleteError;

      setTags(prev => prev.filter(t => t.id !== tagId));
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao remover tag';
      throw new Error(message);
    }
  }, [dealId, queryClient]);

  const setOutcome = useCallback(async (mode: 'won' | 'lost' | 'open', lossReasonId?: string | null) => {
    if (!dealId) return;
    try {
      setSaving(true);
      const updates: Record<string, unknown> = {
        outcome: mode,
        closed_at: mode === 'open' ? null : new Date().toISOString(),
        loss_reason_id: mode === 'lost' ? (lossReasonId ?? null) : null,
      };
      const { error: updateError } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', dealId);
      if (updateError) throw updateError;
      setDeal(prev => prev ? { ...prev, outcome: mode, closed_at: updates.closed_at as string | null, loss_reason_id: updates.loss_reason_id as string | null } : null);
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar desfecho';
      throw new Error(message);
    } finally {
      setSaving(false);
    }
  }, [dealId, queryClient]);

  const moveDealToStage = useCallback(async (stageId: string) => {
    if (!dealId) return;

    try {
      setSaving(true);
      const { error: updateError } = await supabase
        .from('deals_crmecoup')
        .update({ stage_id: stageId })
        .eq('id', dealId);

      if (updateError) throw updateError;

      const newStage = pipelineStages.find(s => s.id === stageId);
      setDeal(prev => prev ? {
        ...prev,
        stage_id: stageId,
        stage: newStage ? { id: newStage.id, name: newStage.name, position: newStage.position } : prev.stage,
      } : null);
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao mover deal';
      throw new Error(message);
    } finally {
      setSaving(false);
    }
  }, [dealId, pipelineStages, queryClient]);

  return {
    deal,
    tags,
    allTags,
    pipelineStages,
    activities,
    loading,
    error,
    saving,
    fetchDeal,
    updateDeal,
    updateContact,
    addTag,
    removeTag,
    moveDealToStage,
    setOutcome,
  };
}
