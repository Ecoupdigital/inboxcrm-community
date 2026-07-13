/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { buildContactContext, interpolateTemplate, type ContactLike } from '@/lib/template-interpolation';

export interface CannedResponse {
  id: string;
  name: string;
  content: string;
  category: string | null;
  variables: string[];
}

export function useCannedResponses(filterText: string) {
  const { currentOrganization } = useOrganizationContext();

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ['canned-responses', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const { data, error } = await supabase
        .from('message_templates_crmecoup')
        .select('id, name, content, category, variables')
        .eq('org_id', currentOrganization.id)
        .eq('is_active', true)
        .order('usage_count', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data || []).map((t: any) => ({
        id: t.id,
        name: t.name,
        content: t.content,
        category: t.category,
        variables: Array.isArray(t.variables) ? t.variables : [],
      })) as CannedResponse[];
    },
    enabled: !!currentOrganization?.id,
    staleTime: 5 * 60 * 1000, // 5 min cache
  });

  const filtered = useMemo(() => {
    if (!filterText) return templates;
    const lower = filterText.toLowerCase();
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(lower) ||
        t.content.toLowerCase().includes(lower)
    );
  }, [templates, filterText]);

  return { responses: filtered, isLoading };
}

/**
 * Interpola variáveis de template com os dados do contato.
 * Fonte única (ECO-122): delega para buildContactContext + interpolateTemplate,
 * então resolve {{nome}}, {{primeiro_nome}}, {{telefone}}, {{email}}, {{empresa}}
 * e o dot-path legado {{contact.name}}.
 */
export function interpolateCannedResponse(
  content: string,
  contact: ContactLike | null
): string {
  if (!contact) return content;
  return interpolateTemplate(content, buildContactContext(contact));
}
