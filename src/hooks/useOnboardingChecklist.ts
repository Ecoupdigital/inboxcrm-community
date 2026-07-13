import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface OnboardingStep {
  key: string;
  label: string;
  description: string;
  done: boolean;
  href: string;
}

async function countRows(table: string, orgId: string): Promise<number> {
  const { count } = await supabase
    .from(table as never)
    .select('id', { count: 'exact', head: true })
    .eq('org_id', orgId);
  return count ?? 0;
}

/**
 * Fase 76-01: checklist de onboarding de org nova. Computa quais passos de setup
 * já foram completados (read-only, sem escrita). Frontend puro.
 */
export function useOnboardingChecklist() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  const query = useQuery({
    queryKey: ['onboarding-checklist', orgId],
    enabled: !!orgId,
    staleTime: 60_000,
    queryFn: async (): Promise<OnboardingStep[]> => {
      const [channels, pipelines, contacts, aiConfigs, automations] = await Promise.all([
        countRows('channels_crmecoup', orgId!),
        countRows('pipelines_crmecoup', orgId!),
        countRows('contacts_crmecoup', orgId!),
        countRows('ai_configurations_crmecoup', orgId!),
        countRows('automations_crmecoup', orgId!),
      ]);
      return [
        { key: 'channel', label: 'Conectar um canal', description: 'WhatsApp ou Instagram para receber mensagens.', done: channels > 0, href: '/app/channels' },
        { key: 'pipeline', label: 'Configurar um pipeline', description: 'Etapas do seu funil de vendas no CRM.', done: pipelines > 0, href: '/app/settings' },
        { key: 'contact', label: 'Adicionar um contato', description: 'Importe ou crie seu primeiro contato.', done: contacts > 0, href: '/app/contacts' },
        { key: 'ai', label: 'Configurar IA', description: 'Conecte um provider (OpenAI/Claude/Gemini) para o atendimento.', done: aiConfigs > 0, href: '/app/ai-settings' },
        { key: 'automation', label: 'Criar uma automação', description: 'Automatize respostas e fluxos.', done: automations > 0, href: '/app/automations' },
      ];
    },
  });

  const steps = query.data ?? [];
  const completed = steps.filter((s) => s.done).length;
  const total = steps.length;
  const allDone = total > 0 && completed === total;

  return { steps, completed, total, allDone, loading: query.isLoading };
}
