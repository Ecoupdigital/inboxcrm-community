import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

// deal_products_crmecoup ainda não está nos tipos gerados — usar helper pontual
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

export interface DealProduct {
  id: string;
  org_id: string;
  deal_id: string;
  product_id: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  position: number;
  created_at: string;
  /** Ajustes de total — persistidos desde migration 20260613191000 */
  discount: number;
  addition: number;
  freight: number;
}

export type DealProductInsert = {
  name: string;
  quantity: number;
  unit_price: number;
  product_id?: string | null;
  position?: number;
  discount?: number;
  addition?: number;
  freight?: number;
};

export type DealProductPatch = Partial<Omit<DealProductInsert, 'position'> & { position: number }>;

export function useDealProducts(dealId: string | null) {
  const [items, setItems] = useState<DealProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const { currentOrganization } = useOrganizationContext();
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
        .from('deal_products_crmecoup')
        .select('id, org_id, deal_id, product_id, name, quantity, unit_price, position, created_at, discount, addition, freight')
        .eq('deal_id', dealId)
        .eq('org_id', orgId)
        .order('position', { ascending: true });
      if (error) throw error;
      setItems(data ?? []);
    } catch (err) {
      console.error('[useDealProducts] fetchItems error:', err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [dealId, orgId]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const addItem = useCallback(
    async (payload: DealProductInsert): Promise<DealProduct> => {
      if (!dealId || !orgId) throw new Error('dealId e orgId obrigatórios');
      const { data, error } = await db
        .from('deal_products_crmecoup')
        .insert({
          org_id: orgId,
          deal_id: dealId,
          name: payload.name,
          quantity: payload.quantity,
          unit_price: payload.unit_price,
          product_id: payload.product_id ?? null,
          position: payload.position ?? items.length,
          discount: payload.discount ?? 0,
          addition: payload.addition ?? 0,
          freight: payload.freight ?? 0,
        })
        .select()
        .single();
      if (error) throw error;
      setItems(prev => [...prev, data as DealProduct]);
      return data as DealProduct;
    },
    [dealId, orgId, items.length]
  );

  const updateItem = useCallback(
    async (id: string, patch: DealProductPatch): Promise<DealProduct> => {
      if (!orgId) throw new Error('orgId obrigatório');
      const { data, error } = await db
        .from('deal_products_crmecoup')
        .update(patch)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (error) throw error;
      setItems(prev => prev.map(item => (item.id === id ? (data as DealProduct) : item)));
      return data as DealProduct;
    },
    [orgId]
  );

  const removeItem = useCallback(
    async (id: string): Promise<void> => {
      if (!orgId) throw new Error('orgId obrigatório');
      const { error } = await db
        .from('deal_products_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (error) throw error;
      setItems(prev => prev.filter(item => item.id !== id));
    },
    [orgId]
  );

  /**
   * saveAll: upsert em lote da lista inteira.
   * Útil para sincronizar o estado local com o banco após múltiplas edições.
   */
  const saveAll = useCallback(
    async (currentItems: DealProduct[]): Promise<void> => {
      if (!dealId || !orgId) throw new Error('dealId e orgId obrigatórios');
      if (currentItems.length === 0) return;
      const payload = currentItems.map((item, idx) => ({
        id: item.id,
        org_id: orgId,
        deal_id: dealId,
        name: item.name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        product_id: item.product_id ?? null,
        position: idx,
        discount: item.discount ?? 0,
        addition: item.addition ?? 0,
        freight: item.freight ?? 0,
      }));
      const { data, error } = await db
        .from('deal_products_crmecoup')
        .upsert(payload, { onConflict: 'id' })
        .select();
      if (error) throw error;
      setItems(data ?? currentItems);
    },
    [dealId, orgId]
  );

  return { items, loading, addItem, updateItem, removeItem, saveAll, refetch: fetchItems };
}
