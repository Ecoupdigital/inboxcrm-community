/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface Agent {
  id: string;
  org_id: string;
  node_id: string;
  automation_id: string;
  agent_name: string;
  agent_type: 'primary' | 'secondary';
  enabled_tools: string[];
  created_at: string;
  updated_at: string;

  // Dados enriquecidos (joins)
  automation_name?: string;
  automation_is_active?: boolean;
  node_label?: string;
  node_config?: any;
  inherited_agents?: string[]; // Lista de agents secundários que herda
}

export interface CreateAgentInput {
  automation_id: string;
  node_id: string;
  agent_name: string;
  agent_type: 'primary' | 'secondary';
  enabled_tools?: string[];
}

export interface UpdateAgentInput {
  agent_name?: string;
  agent_type?: 'primary' | 'secondary';
  enabled_tools?: string[];
}

export function useAgents() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);

  // Fetch agents com dados enriquecidos
  const fetchAgents = async () => {
    if (!currentOrganization?.id) {
      setAgents([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      // Buscar agents (sem join)
      const { data: agentsData, error: agentsError } = await supabase
        .from('ai_agent_nodes_crmecoup')
        .select('*')
        .eq('org_id', currentOrganization.id)
        .order('created_at', { ascending: false });

      if (agentsError) throw agentsError;

      // Buscar automations separadamente
      const automationIds = [...new Set(agentsData?.map((a) => a.automation_id))];
      const { data: automationsData } = await supabase
        .from('automations_crmecoup')
        .select('id, name, is_active')
        .in('id', automationIds);

      // Buscar nodes separadamente
      const nodeIds = [...new Set(agentsData?.map((a) => a.node_id))];
      const { data: nodesData } = await supabase
        .from('automation_nodes_crmecoup')
        .select('id, label, config')
        .in('id', nodeIds);

      // Criar maps para lookup rápido
      const automationsMap = new Map(
        automationsData?.map((a) => [a.id, a]) || []
      );
      const nodesMap = new Map(nodesData?.map((n) => [n.id, n]) || []);

      // Buscar herança para cada agent primary
      const enrichedAgents = await Promise.all(
        (agentsData || []).map(async (agent: any) => {
          let inherited_agents: string[] = [];

          if (agent.agent_type === 'primary') {
            const { data: inheritanceData } = await supabase
              .from('ai_agent_inheritance_crmecoup')
              .select('secondary_agent_name')
              .eq('org_id', currentOrganization.id)
              .eq('primary_agent_name', agent.agent_name)
              .order('inheritance_order');

            inherited_agents = (inheritanceData || []).map(
              (i: any) => i.secondary_agent_name
            );
          }

          const automation = automationsMap.get(agent.automation_id);
          const node = nodesMap.get(agent.node_id);

          return {
            ...agent,
            automation_name: automation?.name,
            automation_is_active: automation?.is_active,
            node_label: node?.label,
            node_config: node?.config,
            inherited_agents,
          };
        })
      );

      setAgents(enrichedAgents);
    } catch (error: any) {
      console.error('Error fetching agents:', error);
      toast({
        title: 'Erro ao carregar agents',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Create agent
  const createAgent = async (input: CreateAgentInput) => {
    if (!currentOrganization?.id) {
      toast({
        title: 'Erro',
        description: 'Nenhuma organização selecionada',
        variant: 'destructive',
      });
      return null;
    }

    try {
      const { data, error } = await supabase
        .from('ai_agent_nodes_crmecoup')
        .insert({
          org_id: currentOrganization.id,
          automation_id: input.automation_id,
          node_id: input.node_id,
          agent_name: input.agent_name,
          agent_type: input.agent_type,
          enabled_tools: input.enabled_tools || [],
        })
        .select()
        .single();

      if (error) throw error;

      toast({
        title: 'Agent criado',
        description: `"${input.agent_name}" foi criado com sucesso.`,
      });

      await fetchAgents();
      return data;
    } catch (error: any) {
      console.error('Error creating agent:', error);
      toast({
        title: 'Erro ao criar agent',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  // Update agent
  const updateAgent = async (agentId: string, input: UpdateAgentInput) => {
    try {
      const { error } = await supabase
        .from('ai_agent_nodes_crmecoup')
        .update(input)
        .eq('id', agentId);

      if (error) throw error;

      toast({
        title: 'Agent atualizado',
        description: 'As alterações foram salvas.',
      });

      await fetchAgents();
    } catch (error: any) {
      console.error('Error updating agent:', error);
      toast({
        title: 'Erro ao atualizar agent',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Delete agent
  const deleteAgent = async (agentId: string) => {
    try {
      // Buscar agent para pegar o nome
      const agent = agents.find((a) => a.id === agentId);

      // Remover registros de herança (se é primary ou secondary)
      if (agent) {
        await supabase
          .from('ai_agent_inheritance_crmecoup')
          .delete()
          .eq('org_id', currentOrganization!.id)
          .or(`primary_agent_name.eq.${agent.agent_name},secondary_agent_name.eq.${agent.agent_name}`);
      }

      // Deletar agent
      const { error } = await supabase
        .from('ai_agent_nodes_crmecoup')
        .delete()
        .eq('id', agentId);

      if (error) throw error;

      toast({
        title: 'Agent excluído',
        description: `"${agent?.agent_name || 'Agent'}" foi removido.`,
      });

      await fetchAgents();
    } catch (error: any) {
      console.error('Error deleting agent:', error);
      toast({
        title: 'Erro ao excluir agent',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Set agent inheritance (for primary agents)
  const setAgentInheritance = async (
    primaryAgentName: string,
    secondaryAgentNames: string[]
  ) => {
    if (!currentOrganization?.id) return;

    try {
      // Remover heranças existentes
      await supabase
        .from('ai_agent_inheritance_crmecoup')
        .delete()
        .eq('org_id', currentOrganization.id)
        .eq('primary_agent_name', primaryAgentName);

      // Adicionar novas heranças
      if (secondaryAgentNames.length > 0) {
        const inheritanceRows = secondaryAgentNames.map((secondaryName, index) => ({
          org_id: currentOrganization.id,
          primary_agent_name: primaryAgentName,
          secondary_agent_name: secondaryName,
          inheritance_order: index,
        }));

        const { error } = await supabase
          .from('ai_agent_inheritance_crmecoup')
          .insert(inheritanceRows);

        if (error) throw error;
      }

      toast({
        title: 'Herança atualizada',
        description: `Agent "${primaryAgentName}" agora herda de ${secondaryAgentNames.length} agent(s).`,
      });

      await fetchAgents();
    } catch (error: any) {
      console.error('Error setting agent inheritance:', error);
      toast({
        title: 'Erro ao configurar herança',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Load on mount and when organization changes
  useEffect(() => {
    fetchAgents();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentOrganization?.id]);

  return {
    agents,
    loading,
    fetchAgents,
    createAgent,
    updateAgent,
    deleteAgent,
    setAgentInheritance,
  };
}
