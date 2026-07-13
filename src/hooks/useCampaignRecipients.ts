/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * useCampaignRecipients — lista (keyset) e exporta destinatários de campanha.
 * Fonte: messages_crmecoup WHERE campaign_id = X via RPC get_campaign_recipients (Fase 73-002).
 * 73-004 (listing + filtro de status) + 73-006 (exportAll CSV) consolidados.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { exportToCsv } from '@/lib/export';

export interface Recipient {
  message_id: string;
  contact_id: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  status: string;
  error_text: string | null;
  provider_message_id: string | null;
  created_at: string;
}
// alias compatível
export type CampaignRecipient = Recipient;

const PAGE_SIZE = 50;

export function useCampaignRecipients(campaignId: string | null | undefined) {
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilterState] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);

  const cursorRef = useRef<{ created_at: string; id: string } | null>(null);
  const loadingRef = useRef(false);

  const fetchPage = useCallback(
    async (reset: boolean) => {
      if (!campaignId) return;
      if (loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const cursor = reset ? null : cursorRef.current;
        const { data, error: rpcError } = await supabase.rpc('get_campaign_recipients' as any, {
          p_campaign_id: campaignId,
          p_limit: PAGE_SIZE,
          p_cursor_created_at: cursor?.created_at ?? null,
          p_cursor_id: cursor?.id ?? null,
          p_status: statusFilter ?? null,
        });
        if (rpcError) throw rpcError;
        const rows: Recipient[] = (data as any[]) ?? [];
        setRecipients(prev => (reset ? rows : [...prev, ...rows]));
        setHasMore(rows.length === PAGE_SIZE);
        if (rows.length > 0) {
          const last = rows[rows.length - 1];
          cursorRef.current = { created_at: last.created_at, id: last.message_id };
        } else if (reset) {
          cursorRef.current = null;
        }
      } catch (err: any) {
        setError(err?.message ?? 'Erro ao carregar destinatarios');
      } finally {
        setLoading(false);
        loadingRef.current = false;
      }
    },
    [campaignId, statusFilter]
  );

  useEffect(() => {
    if (!campaignId) {
      setRecipients([]);
      setHasMore(false);
      cursorRef.current = null;
      return;
    }
    cursorRef.current = null;
    fetchPage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, statusFilter]);

  const loadMore = useCallback(() => fetchPage(false), [fetchPage]);
  const reload = useCallback(() => {
    cursorRef.current = null;
    fetchPage(true);
  }, [fetchPage]);
  const refresh = reload; // alias 73-006

  const setStatusFilter = useCallback((status: string | null) => {
    cursorRef.current = null;
    setRecipients([]);
    setHasMore(false);
    setStatusFilterState(status);
  }, []);

  // 73-006: exporta TODAS as páginas para CSV (independente do statusFilter da UI)
  const exportAll = useCallback(
    async (campaignName: string) => {
      if (!campaignId) return;
      setExportLoading(true);
      try {
        const allRows: Recipient[] = [];
        let localCursor: { created_at: string; id: string } | null = null;
        while (true) {
          const params: Record<string, unknown> = {
            p_campaign_id: campaignId,
            p_limit: 200,
            p_status: null,
          };
          if (localCursor) {
            params.p_cursor_created_at = localCursor.created_at;
            params.p_cursor_id = localCursor.id;
          }
          const { data, error: rpcErr } = await (supabase as any).rpc('get_campaign_recipients', params);
          if (rpcErr) throw rpcErr;
          const rows = ((data ?? []) as Recipient[]);
          allRows.push(...rows);
          if (rows.length < 200) break;
          const last = rows[rows.length - 1];
          localCursor = { created_at: last.created_at, id: last.message_id };
        }
        if (allRows.length === 0) return;
        const csvRows = allRows.map((r) => ({
          contato: r.contact_name ?? '',
          telefone: r.contact_phone ?? '',
          status: r.status,
          erro: r.error_text ?? '',
          provider_message_id: r.provider_message_id ?? '',
          data: r.created_at ? new Date(r.created_at).toLocaleString('pt-BR') : '',
        }));
        const safeName = campaignName.replace(/[^a-zA-Z0-9\-_]/g, '_').toLowerCase();
        exportToCsv(csvRows, `campanha-${safeName}-destinatarios.csv`);
      } finally {
        setExportLoading(false);
      }
    },
    [campaignId]
  );

  return {
    recipients,
    loading,
    error,
    statusFilter,
    setStatusFilter,
    hasMore,
    loadMore,
    reload,
    refresh,
    exportAll,
    exportLoading,
  };
}
