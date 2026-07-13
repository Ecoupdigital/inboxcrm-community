import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';

// deal_attachments_crmecoup ainda não está nos tipos gerados — usar helper pontual
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

export interface DealAttachment {
  id: string;
  org_id: string;
  deal_id: string;
  storage_path: string;
  file_name: string;
  file_size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
}

/** Remove caracteres problemáticos para chaves do Storage. */
function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function useDealAttachments(dealId: string | null) {
  const [items, setItems] = useState<DealAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const orgId = currentOrganization?.id ?? null;

  const fetchItems = useCallback(async () => {
    if (!dealId || !orgId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await db
        .from('deal_attachments_crmecoup')
        .select('id, org_id, deal_id, storage_path, file_name, file_size_bytes, mime_type, uploaded_by, created_at')
        .eq('deal_id', dealId)
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setItems(data ?? []);
    } catch (err) {
      console.error('[useDealAttachments] fetchItems error:', err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [dealId, orgId]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const upload = useCallback(
    async (file: File): Promise<DealAttachment> => {
      if (!dealId || !orgId) throw new Error('dealId e orgId obrigatórios');

      // RV-003: guard de tamanho client-side (bucket limita em 25MB; falhar cedo com msg clara)
      const MAX_FILE_SIZE = 25 * 1024 * 1024;
      if (file.size > MAX_FILE_SIZE) {
        throw new Error(`Arquivo muito grande (máx 25MB). Este tem ${(file.size / 1024 / 1024).toFixed(1)}MB.`);
      }

      const sanitized = sanitizeFileName(file.name);
      const path = `${orgId}/${dealId}/${Date.now()}_${sanitized}`;

      // 1. Upload do binário pro bucket privado
      const { error: storageErr } = await supabase.storage
        .from('deal-attachments')
        .upload(path, file, { upsert: false });
      if (storageErr) throw storageErr;

      // 2. Gravar metadata na tabela
      const { data, error: dbErr } = await db
        .from('deal_attachments_crmecoup')
        .insert({
          org_id: orgId,
          deal_id: dealId,
          storage_path: path,
          file_name: file.name,
          file_size_bytes: file.size,
          mime_type: file.type || null,
          uploaded_by: user?.id ?? null,
        })
        .select()
        .single();

      if (dbErr) {
        // Se falhou o insert de metadata, tentar remover o objeto do Storage para não deixar órfão
        await supabase.storage.from('deal-attachments').remove([path]);
        throw dbErr;
      }

      const att = data as DealAttachment;
      setItems(prev => [att, ...prev]);
      return att;
    },
    [dealId, orgId, user?.id]
  );

  /**
   * Gera URL temporária (1 hora) para download. Bucket é privado — não usar getPublicUrl.
   */
  const getSignedUrl = useCallback(
    async (att: DealAttachment): Promise<string> => {
      const { data, error } = await supabase.storage
        .from('deal-attachments')
        .createSignedUrl(att.storage_path, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
    []
  );

  /**
   * Remove o objeto do Storage E a row de metadata.
   */
  const remove = useCallback(
    async (att: DealAttachment): Promise<void> => {
      if (!orgId) throw new Error('orgId obrigatório');

      // Remover do Storage primeiro
      const { error: storageErr } = await supabase.storage
        .from('deal-attachments')
        .remove([att.storage_path]);
      if (storageErr) throw storageErr;

      // Remover a row de metadata
      const { error: dbErr } = await db
        .from('deal_attachments_crmecoup')
        .delete()
        .eq('id', att.id)
        .eq('org_id', orgId);
      if (dbErr) throw dbErr;

      setItems(prev => prev.filter(item => item.id !== att.id));
    },
    [orgId]
  );

  return { items, loading, upload, remove, getSignedUrl, refetch: fetchItems };
}
