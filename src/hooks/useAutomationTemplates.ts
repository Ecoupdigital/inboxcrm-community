/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export interface AutomationTemplate {
  id: string;
  name: string;
  description?: string;
  category?: string;
  icon?: string;
  template_data: {
    automation: {
      name: string;
      description?: string;
      trigger_type: string;
      trigger_config?: Record<string, any>;
    };
    nodes: any[];
    edges: any[];
  };
  is_public: boolean;
  created_by?: string;
  created_at: string;
  usage_count: number;
}

export function useAutomationTemplates() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [templates, setTemplates] = useState<AutomationTemplate[]>([]);

  // Buscar templates públicos e do usuário
  const fetchTemplates = useCallback(async (category?: string) => {
    setLoading(true);
    try {
      // Buscar templates públicos ou do usuário atual
      // Para templates privados, precisamos usar o user_id, não org_id
      const { data: { user } } = await supabase.auth.getUser();
      
      let query = supabase
        .from('automation_templates_crmecoup')
        .select('*');
      
      // Se há usuário, buscar templates públicos OU do usuário
      if (user?.id) {
        query = query.or(`is_public.eq.true,created_by.eq.${user.id}`);
      } else {
        // Se não há usuário, apenas templates públicos
        query = query.eq('is_public', true);
      }
      
      query = query
        .order('usage_count', { ascending: false })
        .order('created_at', { ascending: false });

      if (category) {
        query = query.eq('category', category);
      }

      const { data, error } = await query;

      if (error) throw error;
      setTemplates((data || []) as AutomationTemplate[]);
    } catch (error: any) {
      console.error('Error fetching templates:', error);
      toast({
        title: 'Erro ao carregar templates',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Criar template a partir de automação
  const createTemplate = useCallback(async (
    name: string,
    description: string | undefined,
    category: string,
    templateData: AutomationTemplate['template_data'],
    isPublic: boolean = true
  ): Promise<AutomationTemplate | null> => {
    setLoading(true);
    try {
      // Obter user_id do usuário atual
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user?.id) {
        toast({
          title: 'Erro',
          description: 'Usuário não autenticado.',
          variant: 'destructive',
        });
        return null;
      }

      const { data, error } = await supabase
        .from('automation_templates_crmecoup')
        .insert({
          name,
          description,
          category,
          template_data: templateData,
          is_public: isPublic,
          created_by: user.id,
        })
        .select()
        .single();

      if (error) throw error;

      toast({
        title: 'Template criado',
        description: 'Template salvo com sucesso.',
      });

      return data as AutomationTemplate;
    } catch (error: any) {
      console.error('Error creating template:', error);
      toast({
        title: 'Erro ao criar template',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Incrementar contador de uso
  const incrementUsage = useCallback(async (templateId: string) => {
    try {
      // Usar update direto já que a função RPC pode não existir ainda
      const { data: template } = await supabase
        .from('automation_templates_crmecoup')
        .select('usage_count')
        .eq('id', templateId)
        .single();

      if (template) {
        await supabase
          .from('automation_templates_crmecoup')
          .update({ usage_count: (template.usage_count || 0) + 1 })
          .eq('id', templateId);
      }
    } catch (error: any) {
      console.error('Error incrementing usage:', error);
    }
  }, []);

  // Deletar template
  const deleteTemplate = useCallback(async (templateId: string): Promise<boolean> => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from('automation_templates_crmecoup')
        .delete()
        .eq('id', templateId);

      if (error) throw error;

      setTemplates(prev => prev.filter(t => t.id !== templateId));

      toast({
        title: 'Template deletado',
        description: 'Template removido com sucesso.',
      });

      return true;
    } catch (error: any) {
      console.error('Error deleting template:', error);
      toast({
        title: 'Erro ao deletar template',
        description: error.message,
        variant: 'destructive',
      });
      return false;
    } finally {
      setLoading(false);
    }
  }, [toast]);

  return {
    templates,
    loading,
    fetchTemplates,
    createTemplate,
    incrementUsage,
    deleteTemplate,
  };
}

