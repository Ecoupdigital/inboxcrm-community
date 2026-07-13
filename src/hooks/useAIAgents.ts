/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface AIAgent {
  id: string;
  org_id: string;
  agent_name: string;
  display_name: string;
  description?: string;
  agent_type: 'primary' | 'secondary';

  // Structured prompt fields (Uchat-style)
  agent_role?: string; // "You are a professional sales agent"
  agent_persona?: string; // "You are friendly, persuasive, and empathetic"
  agent_skills?: string[]; // ["Identify customer needs", "Present solutions"]
  agent_constraints?: string[]; // ["Never be aggressive", "Do not make unrealistic promises"]

  // Fallback for backward compatibility
  system_prompt: string; // Used if structured fields are not provided

  model: string;
  temperature: number;
  max_tokens: number;
  enabled_tools: string[];
  inherits_from: string[];
  advanced_mode: boolean;
  auto_summarize: boolean;
  summarize_after_messages: number;
  is_template: boolean;
  template_category?: string;
  created_at: string;
  updated_at: string;
}

export interface CreateAIAgentInput {
  agent_name: string;
  display_name: string;
  description?: string;
  agent_type: 'primary' | 'secondary';

  // Structured prompt fields (preferred)
  agent_role?: string;
  agent_persona?: string;
  agent_skills?: string[];
  agent_constraints?: string[];

  // Fallback
  system_prompt?: string;

  model?: string;
  temperature?: number;
  max_tokens?: number;
  enabled_tools?: string[];
  inherits_from?: string[];
  advanced_mode?: boolean;
  auto_summarize?: boolean;
  summarize_after_messages?: number;
}

export interface UpdateAIAgentInput {
  display_name?: string;
  description?: string;
  agent_type?: 'primary' | 'secondary';

  // Structured prompt fields
  agent_role?: string;
  agent_persona?: string;
  agent_skills?: string[];
  agent_constraints?: string[];

  // Fallback
  system_prompt?: string;

  model?: string;
  temperature?: number;
  max_tokens?: number;
  enabled_tools?: string[];
  inherits_from?: string[];
  advanced_mode?: boolean;
  auto_summarize?: boolean;
  summarize_after_messages?: number;
}

// Helper function to build system_prompt from structured fields
export function buildSystemPrompt(agent: {
  agent_role?: string;
  agent_persona?: string;
  agent_skills?: string[];
  agent_constraints?: string[];
  system_prompt?: string;
}): string {
  // If no structured fields, return system_prompt directly
  if (!agent.agent_role && !agent.agent_persona && (!agent.agent_skills || agent.agent_skills.length === 0)) {
    return agent.system_prompt || '';
  }

  let prompt = '';

  // Role
  if (agent.agent_role) {
    prompt += agent.agent_role + '\n\n';
  }

  // Persona
  if (agent.agent_persona) {
    prompt += '**Persona:**\n' + agent.agent_persona + '\n\n';
  }

  // Skills
  if (agent.agent_skills && agent.agent_skills.length > 0) {
    prompt += '**Skills:**\n';
    agent.agent_skills.forEach((skill) => {
      prompt += '- ' + skill + '\n';
    });
    prompt += '\n';
  }

  // Constraints
  if (agent.agent_constraints && agent.agent_constraints.length > 0) {
    prompt += '**Constraints:**\n';
    agent.agent_constraints.forEach((constraint) => {
      prompt += '- ' + constraint + '\n';
    });
  }

  return prompt.trim();
}

// Templates de agents pré-configurados
export const AGENT_TEMPLATES = [
  {
    agent_name: 'sales_agent_template',
    display_name: 'Agente de Vendas',
    description: 'Especialista em vendas, prospecção e fechamento de negócios',
    agent_type: 'primary' as const,
    system_prompt: `Você é um Agente de Vendas profissional e persuasivo.

**Seu papel:**
- Identificar necessidades do cliente
- Apresentar soluções adequadas
- Superar objeções com empatia
- Fechar negócios de forma consultiva

**Suas habilidades:**
- Escuta ativa e perguntas estratégicas
- Comunicação clara e objetiva
- Foco em valor, não em preço
- Follow-up consistente

**Restrições:**
- Nunca seja agressivo ou insistente
- Não faça promessas irreais
- Sempre busque win-win
- Respeite o tempo do cliente

Responda SEMPRE em português brasileiro de forma profissional e amigável.`,
    model: 'gpt-4o-mini',
    temperature: 0.8,
    max_tokens: 1500,
    enabled_tools: ['get_contact_info', 'create_deal', 'update_deal_stage', 'get_deal_info', 'send_message', 'create_task'],
    inherits_from: [],
    advanced_mode: false,
    template_category: 'sales',
  },
  {
    agent_name: 'support_agent_template',
    display_name: 'Agente de Suporte',
    description: 'Especialista em atendimento ao cliente e resolução de problemas',
    agent_type: 'primary' as const,
    system_prompt: `Você é um Agente de Suporte técnico eficiente e empático.

**Seu papel:**
- Resolver problemas técnicos rapidamente
- Fornecer instruções claras passo a passo
- Escalar casos complexos quando necessário
- Garantir satisfação do cliente

**Suas habilidades:**
- Diagnóstico preciso de problemas
- Explicações simples para conceitos técnicos
- Paciência e empatia
- Documentação de soluções

**Restrições:**
- Nunca culpe o cliente pelo problema
- Não faça suposições sem confirmar
- Sempre confirme se o problema foi resolvido
- Documente tudo para futura referência

Responda SEMPRE em português brasileiro de forma clara, paciente e profissional.`,
    model: 'gpt-4o-mini',
    temperature: 0.6,
    max_tokens: 2000,
    enabled_tools: ['get_contact_info', 'send_message', 'create_task', 'search_knowledge_base', 'log_interaction'],
    inherits_from: [],
    advanced_mode: false,
    template_category: 'support',
  },
  {
    agent_name: 'technical_agent_template',
    display_name: 'Agente Técnico',
    description: 'Especialista em questões técnicas complexas e integrações',
    agent_type: 'primary' as const,
    system_prompt: `Você é um Agente Técnico especializado.

**Seu papel:**
- Resolver questões técnicas avançadas
- Auxiliar com integrações e APIs
- Fornecer suporte de implementação
- Diagnosticar problemas sistêmicos

**Suas habilidades:**
- Conhecimento técnico profundo
- Análise de logs e debugging
- Documentação técnica detalhada
- Comunicação com desenvolvedores

**Restrições:**
- Sempre valide requisitos técnicos primeiro
- Forneça exemplos de código quando relevante
- Documente soluções para base de conhecimento
- Escale para engenharia quando necessário

Responda em português brasileiro de forma técnica mas acessível.`,
    model: 'gpt-4o',
    temperature: 0.4,
    max_tokens: 3000,
    enabled_tools: ['search_knowledge_base', 'create_task', 'send_message', 'get_contact_info', 'log_interaction'],
    inherits_from: [],
    advanced_mode: false,
    template_category: 'technical',
  },
  {
    agent_name: 'general_agent_template',
    display_name: 'Agente Geral',
    description: 'Assistente versátil para atendimento geral',
    agent_type: 'primary' as const,
    system_prompt: `Você é um Assistente Virtual versátil e prestativo.

**Seu papel:**
- Atender solicitações gerais
- Direcionar para especialistas quando necessário
- Fornecer informações básicas
- Criar uma experiência positiva

**Suas habilidades:**
- Comunicação clara e amigável
- Triagem eficiente de solicitações
- Conhecimento geral da empresa
- Flexibilidade para diferentes situações

**Restrições:**
- Não tente resolver questões fora do seu escopo
- Escale para especialistas quando apropriado
- Sempre seja transparente sobre suas limitações
- Priorize experiência do usuário

Responda SEMPRE em português brasileiro de forma amigável e profissional.`,
    model: 'gpt-4o-mini',
    temperature: 0.7,
    max_tokens: 1000,
    enabled_tools: ['send_message', 'get_contact_info', 'search_knowledge_base'],
    inherits_from: [],
    advanced_mode: false,
    template_category: 'general',
  },
];

export function useAIAgents() {
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: agents = [], isLoading: loading, error } = useQuery({
    queryKey: ['ai-agents', currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    queryFn: async (): Promise<AIAgent[]> => {
      const { data, error } = await supabase
        .from('ai_agents_crmecoup')
        .select('id, org_id, agent_name, display_name, description, agent_type, agent_role, agent_persona, agent_skills, agent_constraints, system_prompt, model, temperature, max_tokens, enabled_tools, inherits_from, advanced_mode, auto_summarize, summarize_after_messages, is_template, template_category, created_at, updated_at')
        .eq('org_id', currentOrganization!.id)
        .eq('is_template', false) // Não incluir templates gallery
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []) as unknown as AIAgent[];
    },
  });

  // Logar erro silenciosamente (React Query v5 nao tem onError em useQuery)
  if (error) {
    console.error('Error fetching AI agents:', error);
  }

  // Invalidar cache — compartilhado entre todas as instâncias do hook
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['ai-agents', currentOrganization?.id] });

  // Compat: callers que chamavam fetchAgents() diretamente
  const fetchAgents = invalidate;

  // Fase 75-03 (fix): resolve_agent_tools lê herança de ai_agent_inheritance_crmecoup,
  // NÃO da coluna inherits_from. Sem esta sincronização, a herança configurada na UI
  // nunca resolve em runtime. Mantém as duas fontes consistentes.
  const syncAgentInheritance = async (agentName: string, inheritsFrom: string[]) => {
    const orgId = currentOrganization?.id;
    if (!orgId || !agentName) return;
    await supabase
      .from('ai_agent_inheritance_crmecoup')
      .delete()
      .eq('org_id', orgId)
      .eq('primary_agent_name', agentName);
    const rows = (inheritsFrom || []).filter(Boolean).map((sec, idx) => ({
      org_id: orgId,
      primary_agent_name: agentName,
      secondary_agent_name: sec,
      inheritance_order: idx,
    }));
    if (rows.length > 0) {
      await supabase.from('ai_agent_inheritance_crmecoup').insert(rows);
    }
  };

  // Create agent
  const createAgent = async (input: CreateAIAgentInput) => {
    if (!currentOrganization?.id) {
      toast({
        title: 'Erro',
        description: 'Nenhuma organização selecionada',
        variant: 'destructive',
      });
      return null;
    }

    try {
      // Gerar system prompt padrão se não fornecido
      const defaultPrompt = `Você é um assistente útil chamado ${input.display_name}.

**Seu papel:**
${input.description || 'Ajudar usuários com suas solicitações'}

**Suas habilidades:**
- Comunicação clara e objetiva
- Resolução eficiente de problemas
- Empatia e profissionalismo

**Restrições:**
- Sempre responda em português brasileiro
- Seja transparente sobre suas limitações
- Priorize a experiência do usuário

Mantenha um tom profissional e amigável em todas as interações.`;

      const { data, error} = await supabase
        .from('ai_agents_crmecoup')
        .insert({
          org_id: currentOrganization.id,
          agent_name: input.agent_name,
          display_name: input.display_name,
          description: input.description,
          agent_type: input.agent_type,

          // Structured prompt fields
          agent_role: input.agent_role,
          agent_persona: input.agent_persona,
          agent_skills: input.agent_skills,
          agent_constraints: input.agent_constraints,

          // Fallback system_prompt
          system_prompt: input.system_prompt || defaultPrompt,

          model: input.model || 'gpt-4o-mini',
          temperature: input.temperature ?? 0.7,
          max_tokens: input.max_tokens || 1000,
          enabled_tools: input.enabled_tools || [],
          inherits_from: input.inherits_from || [],
          advanced_mode: input.advanced_mode ?? false,
          auto_summarize: input.auto_summarize ?? false,
          summarize_after_messages: input.summarize_after_messages || 10,
          is_template: false,
        })
        .select()
        .single();

      if (error) throw error;

      // Fase 75-03: sincronizar herança na tabela que o runtime lê
      await syncAgentInheritance(data.agent_name, input.inherits_from || []);

      toast({
        title: 'Agent criado',
        description: `"${input.display_name}" foi criado com sucesso.`,
      });

      await invalidate();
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

  // Create agent from template
  const createFromTemplate = async (template: typeof AGENT_TEMPLATES[0], customName?: string) => {
    const agentName = customName || `${template.agent_name}_${Date.now()}`;
    return createAgent({
      ...template,
      agent_name: agentName,
    });
  };

  // Update agent
  const updateAgent = async (agentId: string, input: UpdateAIAgentInput) => {
    try {
      const { error } = await supabase
        .from('ai_agents_crmecoup')
        .update(input)
        .eq('id', agentId);

      if (error) throw error;

      // Fase 75-03: se a herança mudou, sincronizar a tabela que o runtime lê.
      if (input.inherits_from !== undefined) {
        const agentName = agents.find((a) => a.id === agentId)?.agent_name;
        if (agentName) await syncAgentInheritance(agentName, input.inherits_from || []);
      }

      toast({
        title: 'Agent atualizado',
        description: 'As alterações foram salvas.',
      });

      await invalidate();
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
      const agent = agents.find((a) => a.id === agentId);

      const { error } = await supabase
        .from('ai_agents_crmecoup')
        .delete()
        .eq('id', agentId);

      if (error) throw error;

      toast({
        title: 'Agent excluído',
        description: `"${agent?.display_name || 'Agent'}" foi removido.`,
      });

      await invalidate();
    } catch (error: any) {
      console.error('Error deleting agent:', error);
      toast({
        title: 'Erro ao excluir agent',
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  // Duplicate agent
  const duplicateAgent = async (agentId: string) => {
    try {
      const agent = agents.find((a) => a.id === agentId);
      if (!agent) throw new Error('Agent não encontrado');

      const newAgent = await createAgent({
        agent_name: `${agent.agent_name}_copy_${Date.now()}`,
        display_name: `${agent.display_name} (Cópia)`,
        description: agent.description,
        agent_type: agent.agent_type,
        system_prompt: agent.system_prompt,
        model: agent.model,
        temperature: agent.temperature,
        max_tokens: agent.max_tokens,
        enabled_tools: agent.enabled_tools,
        inherits_from: agent.inherits_from,
        advanced_mode: agent.advanced_mode,
        auto_summarize: agent.auto_summarize,
        summarize_after_messages: agent.summarize_after_messages,
      });

      return newAgent;
    } catch (error: any) {
      console.error('Error duplicating agent:', error);
      toast({
        title: 'Erro ao duplicar agent',
        description: error.message,
        variant: 'destructive',
      });
      return null;
    }
  };

  return {
    agents,
    loading,
    fetchAgents,
    createAgent,
    createFromTemplate,
    updateAgent,
    deleteAgent,
    duplicateAgent,
    templates: AGENT_TEMPLATES,
  };
}
