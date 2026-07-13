import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface CsatResponse {
  id: string;
  org_id: string;
  conversation_id: string | null;
  contact_id: string | null;
  survey_type: 'csat' | 'nps';
  score: number;
  comment: string | null;
  created_at: string;
}

export interface SubmitCsatInput {
  survey_type?: 'csat' | 'nps';
  score: number;
  comment?: string;
  conversation_id?: string;
  contact_id?: string;
}

/**
 * Fase 76-04: CSAT/NPS. Registra respostas e agrega (média CSAT, NPS score).
 * Read/write na tabela csat_responses_crmecoup (RLS por org). Sem envio externo.
 */
export function useCsat() {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const qc = useQueryClient();

  const { data: responses = [], isLoading: loading } = useQuery({
    queryKey: ['csat', orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<CsatResponse[]> => {
      const { data, error } = await supabase
        .from('csat_responses_crmecoup')
        .select('id, org_id, conversation_id, contact_id, survey_type, score, comment, created_at')
        .eq('org_id', orgId ?? '')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data as CsatResponse[]) || [];
    },
  });

  const submit = async (input: SubmitCsatInput): Promise<boolean> => {
    if (!orgId) return false;
    const { error } = await supabase.from('csat_responses_crmecoup').insert({
      org_id: orgId,
      survey_type: input.survey_type ?? 'csat',
      score: input.score,
      comment: input.comment ?? null,
      conversation_id: input.conversation_id ?? null,
      contact_id: input.contact_id ?? null,
    });
    if (error) return false;
    qc.invalidateQueries({ queryKey: ['csat', orgId] });
    return true;
  };

  // Agregações
  const csat = responses.filter((r) => r.survey_type === 'csat');
  const avgCsat = csat.length ? csat.reduce((s, r) => s + r.score, 0) / csat.length : 0;

  const nps = responses.filter((r) => r.survey_type === 'nps');
  const promoters = nps.filter((r) => r.score >= 9).length;
  const detractors = nps.filter((r) => r.score <= 6).length;
  const npsScore = nps.length ? Math.round(((promoters - detractors) / nps.length) * 100) : 0;

  return { responses, loading, submit, avgCsat, npsScore, csatCount: csat.length, npsCount: nps.length };
}
