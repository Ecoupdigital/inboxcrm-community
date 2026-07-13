/**
 * useCampaignsRealtime — subscribe a UPDATE em campaigns_crmecoup ou boosts_crmecoup
 * via Supabase Realtime (postgres_changes).
 *
 * Fase 73-006: permite que a lista de campanhas/boosts atualize contadores e status
 * em tempo real sem refresh manual.
 *
 * A publication supabase_realtime foi habilitada para essas tabelas na migration
 * 20260613213000_f73_realtime_campaigns_boosts.sql.
 *
 * Uso:
 *   useCampaignsRealtime(orgId, refetch)        -- para campaigns
 *   useCampaignsRealtime(orgId, fetchBoosts, 'boosts_crmecoup')  -- para boosts
 */
import { useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';

type TableName = 'campaigns_crmecoup' | 'boosts_crmecoup';

/**
 * @param orgId - ID da organização atual (undefined = não subscreve)
 * @param onChange - callback chamado quando qualquer UPDATE chegar
 * @param table - tabela a monitorar (default: campaigns_crmecoup)
 * @param debounceMs - debounce do callback em ms (default: 500)
 */
export function useCampaignsRealtime(
  orgId: string | undefined,
  onChange: () => void,
  table: TableName = 'campaigns_crmecoup',
  debounceMs = 500
): void {
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChange);

  // Manter ref atualizada sem re-criar o canal
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!orgId) return;

    const channelName = `${table}:org:${orgId}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table,
          filter: `org_id=eq.${orgId}`,
        },
        (_payload) => {
          // Debounce: vários UPDATEs rápidos (ex: batch de sent_count) viram 1 refetch
          if (debounceRef.current) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(() => {
            onChangeRef.current();
          }, debounceMs);
        }
      )
      .subscribe();

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      supabase.removeChannel(channel);
    };
  }, [orgId, table, debounceMs]);
}
