/**
 * Hooks de export LGPD (Art. 18 — direito de portabilidade).
 *
 * - useExportJobs(): React Query com polling de 5s enquanto ha job
 *   queued/processing. Lista 20 jobs mais recentes da org corrente.
 * - useRequestExport(): mutation que chama POST /export-org-data.
 *   Enfileira job (servidor valida owner/admin + rate-limit).
 *
 * Ref: WL-21-06, RESEARCH 2.5
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export type ExportJobStatus = 'queued' | 'processing' | 'ready' | 'failed' | 'expired';

export interface ExportJob {
  id: string;
  org_id: string;
  requested_by: string;
  status: ExportJobStatus;
  download_url: string | null;
  download_path: string | null;
  file_size_bytes: number | null;
  manifest_json: Record<string, unknown> | null;
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
  created_at: string;
}

/**
 * Lista jobs de export da org corrente. Refetch 5s enquanto ha job em
 * queued/processing (pra UI atualizar sozinha quando worker termina).
 */
export function useExportJobs() {
  const { currentOrganization } = useOrganizationContext();

  return useQuery<ExportJob[]>({
    queryKey: ['export-jobs', currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    refetchInterval: (query) => {
      const jobs = query.state.data;
      if (!jobs) return false;
      const hasPending = jobs.some(j => j.status === 'queued' || j.status === 'processing');
      return hasPending ? 5000 : false;
    },
    queryFn: async () => {
      const { data, error } = await supabase
        .from('export_jobs_crmecoup')
        .select('*')
        .eq('org_id', currentOrganization!.id)
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data || []) as ExportJob[];
    },
  });
}

/**
 * Solicita novo export. Invalida cache apos sucesso pra UI atualizar.
 * Servidor dedupa: se ja existe job queued/processing, retorna o existente.
 */
export function useRequestExport() {
  const qc = useQueryClient();
  const { currentOrganization } = useOrganizationContext();

  return useMutation({
    mutationFn: async () => {
      if (!currentOrganization?.id) {
        throw new Error('Organizacao nao selecionada');
      }
      const { data, error } = await supabase.functions.invoke('export-org-data', {
        body: { org_id: currentOrganization.id },
      });
      if (error) throw error;
      return data as { job_id: string; status: ExportJobStatus; message?: string };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['export-jobs', currentOrganization?.id] });
    },
  });
}
