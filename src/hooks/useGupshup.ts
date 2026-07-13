/**
 * useGupshup — React Query wrappers para gupshup-channel-save e teste de conexao via gupshup-send.
 * Fase 51-06 — GS-51-06.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export interface GupshupSaveInput {
  channel_id?: string;
  org_id: string;
  app_name: string;
  app_id: string;
  api_key: string;
  phone_number: string;
  partner_token?: string;
  name?: string;
}

export interface GupshupSaveResponse {
  ok: boolean;
  channel: {
    id: string;
    org_id: string;
    type: string;
    provider: string;
    is_active: boolean;
    config_json: Record<string, unknown>;
  };
  mode: 'create' | 'update';
  /** URL completa do callback Gupshup (com token), pronta pra colar no dashboard Gupshup. */
  webhook_url?: string | null;
  /** Em UPDATE, indica se o webhook_secret foi rotacionado nesta operacao. */
  rotated?: boolean;
}

export interface GupshupTestInput {
  channel_id: string;
  to: string;
}

export function useGupshup() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const save = useMutation<GupshupSaveResponse, Error, GupshupSaveInput>({
    mutationFn: async (input) => {
      const { data, error } = await supabase.functions.invoke('gupshup-channel-save', {
        body: input,
      });
      if (error) throw error;
      if (!data?.ok) {
        throw new Error((data?.error as string) || 'Falha ao salvar canal Gupshup');
      }
      return data as GupshupSaveResponse;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['channels'] });
      toast({
        title: data.mode === 'update' ? 'Canal Gupshup atualizado' : 'Canal Gupshup criado',
        description: 'Credenciais encriptadas e canal pronto pra uso.',
      });
    },
    onError: (err) => {
      toast({
        title: 'Erro ao salvar canal Gupshup',
        description: err.message,
        variant: 'destructive',
      });
    },
  });

  const testConnection = useMutation<unknown, Error, GupshupTestInput>({
    mutationFn: async ({ channel_id, to }) => {
      const { data, error } = await supabase.functions.invoke('gupshup-send', {
        body: {
          channel_id,
          to: to.replace(/\D/g, ''),
          type: 'text',
          body: '[E2E] Teste de conexao Gupshup via CRM EcoUp',
        },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast({
        title: 'Conexao OK',
        description: 'Mensagem de teste enviada via Gupshup.',
      });
    },
    onError: (err) => {
      toast({
        title: 'Conexao falhou',
        description: err.message,
        variant: 'destructive',
      });
    },
  });

  return { save, testConnection };
}

/**
 * useGenerateWebhookUrl — Invoca edge fn `gupshup-channel-webhook-url` com role gate.
 *
 * Frontend NUNCA mais le `webhook_secret` direto via RLS (priv-esc fix N-P0-2, Fase 53-01).
 * Server-side role gate (owner/admin/reseller_admin/super_admin) garante que viewer
 * recebe 403 e nao consegue forjar POSTs no webhook publico.
 *
 * Retorna `null` quando:
 *  - Canal legado sem webhook_secret (response.legacy_no_secret=true)
 *  - 403 INSUFFICIENT_ROLE (viewer ou role insuficiente — toast de erro)
 *  - 404 CHANNEL_NOT_FOUND_OR_WRONG_TYPE (cross-org ou tipo errado)
 */
export function useGenerateWebhookUrl(channelId: string | undefined) {
  const { toast } = useToast();
  return useQuery({
    queryKey: ['gupshup', 'webhook-url', channelId],
    enabled: !!channelId,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.functions.invoke(
        'gupshup-channel-webhook-url',
        { body: { channel_id: channelId } },
      );
      if (error) {
        // Erro 403 vem como FunctionsHttpError com context.status (supabase-js v2).
        const status = (error as { context?: { status?: number } }).context?.status;
        if (status === 403) {
          toast({
            title: 'Sem permissao',
            description: 'Apenas owner/admin/reseller podem visualizar o webhook URL.',
            variant: 'destructive',
          });
          return null;
        }
        if (status === 404) {
          // Cross-org ou canal nao-Gupshup — no-op silencioso (banner some).
          return null;
        }
        console.error('[useGenerateWebhookUrl] invoke error', error);
        throw error;
      }
      if (data?.legacy_no_secret) return null;
      return (data?.webhook_url as string | null) ?? null;
    },
    staleTime: 5 * 60_000, // URL nao muda salvo rotacao explicita via gupshup-channel-save
    retry: (failureCount, error) => {
      // Nao retry em 403/404 (problema permanente, nao transitorio).
      const status = (error as { context?: { status?: number } }).context?.status;
      if (status === 403 || status === 404) return false;
      return failureCount < 2;
    },
  });
}
