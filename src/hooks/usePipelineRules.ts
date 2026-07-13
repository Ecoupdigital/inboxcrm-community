/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import type { TablesInsert } from '@/integrations/supabase/types';

export interface PipelineRule {
  id: string;
  org_id: string;
  name: string;
  description?: string;
  is_active: boolean;
  priority: number;
  conditions: Record<string, any>;
  target_pipeline_id: string;
  target_stage_id?: string;
  assignee_id?: string;
  created_at: string;
  updated_at: string;
  // Relations
  pipelines_crmecoup?: {
    name: string;
  };
  stages_crmecoup?: {
    name: string;
    position: number;
  };
}

export interface PipelineRuleConditions {
  channel_type?: 'whatsapp' | 'email' | 'ig' | 'webchat';
  channel_provider?: string;
  keywords?: string[];
  contact_attributes?: Record<string, any>;
  contact_phone?: string;
  business_hours_only?: boolean;
}

export function usePipelineRules() {
  const [rules, setRules] = useState<PipelineRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  useEffect(() => {
    if (user && currentOrganization?.id) {
      fetchRules();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, currentOrganization?.id]);

  const fetchRules = async () => {
    if (!currentOrganization?.id) return;
    try {
      setLoading(true);
      setError(null);

      const { data, error } = await supabase
        .from('pipeline_rules_crmecoup')
        .select(`
          *,
          pipelines_crmecoup(name),
          stages_crmecoup(name, position)
        `)
        .eq('org_id', currentOrganization.id)
        .order('priority', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;
      setRules((data || []) as unknown as PipelineRule[]);
    } catch (err) {
      console.error('Error fetching pipeline rules:', err);
      setError(err instanceof Error ? err.message : 'Erro ao carregar regras');
      toast({
        title: "Erro ao carregar regras",
        description: "Não foi possível carregar as regras de pipeline.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const createRule = async (ruleData: {
    name: string;
    description?: string;
    priority?: number;
    conditions: PipelineRuleConditions;
    target_pipeline_id: string;
    target_stage_id?: string;
    assignee_id?: string;
  }) => {
    try {
      const { data, error } = await supabase
        .from('pipeline_rules_crmecoup')
        .insert({
          ...ruleData,
          priority: ruleData.priority || 0,
          is_active: true
        } as unknown as TablesInsert<'pipeline_rules_crmecoup'>)
        .select()
        .single();

      if (error) throw error;

      await fetchRules();
      toast({
        title: "Regra criada!",
        description: `A regra "${ruleData.name}" foi criada com sucesso.`,
      });
      
      return data;
    } catch (err) {
      console.error('Error creating pipeline rule:', err);
      toast({
        title: "Erro ao criar regra",
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: "destructive",
      });
      throw err;
    }
  };

  const updateRule = async (id: string, updates: Partial<PipelineRule>) => {
    try {
      const { data, error } = await supabase
        .from('pipeline_rules_crmecoup')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      await fetchRules();
      toast({
        title: "Regra atualizada!",
        description: "A regra foi atualizada com sucesso.",
      });
      
      return data;
    } catch (err) {
      console.error('Error updating pipeline rule:', err);
      toast({
        title: "Erro ao atualizar regra",
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: "destructive",
      });
      throw err;
    }
  };

  const deleteRule = async (id: string) => {
    try {
      const { error } = await supabase
        .from('pipeline_rules_crmecoup')
        .delete()
        .eq('id', id);

      if (error) throw error;

      await fetchRules();
      toast({
        title: "Regra excluída!",
        description: "A regra foi excluída com sucesso.",
      });
    } catch (err) {
      console.error('Error deleting pipeline rule:', err);
      toast({
        title: "Erro ao excluir regra",
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: "destructive",
      });
      throw err;
    }
  };

  const toggleRuleActive = async (id: string, isActive: boolean) => {
    try {
      const { data, error } = await supabase
        .from('pipeline_rules_crmecoup')
        .update({ is_active: isActive })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      await fetchRules();
      toast({
        title: isActive ? "Regra ativada!" : "Regra desativada!",
        description: `A regra foi ${isActive ? 'ativada' : 'desativada'} com sucesso.`,
      });
      
      return data;
    } catch (err) {
      console.error('Error toggling pipeline rule:', err);
      toast({
        title: "Erro ao alterar status",
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: "destructive",
      });
      throw err;
    }
  };

  const reorderRules = async (rulesWithNewPriority: { id: string; priority: number }[]) => {
    try {
      // Update priorities in batch
      const updates = rulesWithNewPriority.map(({ id, priority }) =>
        supabase
          .from('pipeline_rules_crmecoup')
          .update({ priority })
          .eq('id', id)
      );

      await Promise.all(updates);
      await fetchRules();
      
      toast({
        title: "Ordem atualizada!",
        description: "A ordem das regras foi atualizada com sucesso.",
      });
    } catch (err) {
      console.error('Error reordering pipeline rules:', err);
      toast({
        title: "Erro ao reordenar regras",
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: "destructive",
      });
      throw err;
    }
  };

  // NOTA: evaluate_pipeline_rules avalia TODAS as regras da org (nao por ruleId).
  const testRule = async (_ruleId: string, testData: {
    channel_type?: string;
    channel_provider?: string;
    message_body?: string;
    contact_attributes?: Record<string, any>;
    contact_phone?: string;
  }) => {
    try {
      if (!currentOrganization?.id) throw new Error('Organização não encontrada');

      const membership = { org_id: currentOrganization.id };

      // Call the database function to test the rule
      const { data, error } = await supabase.rpc('evaluate_pipeline_rules', {
        org_id_param: membership.org_id,
        channel_type_param: testData.channel_type,
        channel_provider_param: testData.channel_provider,
        message_body_param: testData.message_body,
        contact_attributes_param: testData.contact_attributes || {},
        contact_phone_param: testData.contact_phone
      });

      if (error) throw error;
      return data;
    } catch (err) {
      console.error('Error testing pipeline rule:', err);
      throw err;
    }
  };

  return {
    rules,
    loading,
    error,
    fetchRules,
    createRule,
    updateRule,
    deleteRule,
    toggleRuleActive,
    reorderRules,
    testRule
  };
}
