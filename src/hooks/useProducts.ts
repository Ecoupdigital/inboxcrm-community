/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface Product {
  id: string;
  org_id: string;
  name: string;
  sku: string | null;
  price: number;
  description: string | null;
  created_at: string;
}

export type ProductInsert = Omit<Product, 'id' | 'org_id' | 'created_at'>;
export type ProductUpdate = Partial<ProductInsert>;

export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchProducts = useCallback(async () => {
    if (!orgId) { setProducts([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('products_crmecoup')
        .select('id, org_id, name, sku, price, description, created_at')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });
      if (err) throw err;
      setProducts(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar produtos';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  const createProduct = async (payload: ProductInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('products_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setProducts(prev => [data, ...prev]);
      toast({ title: 'Produto criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as Product;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar produto';
      toast({ title: 'Erro ao criar produto', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateProduct = async (id: string, payload: ProductUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('products_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setProducts(prev => prev.map(p => (p.id === id ? { ...p, ...data } : p)));
      toast({ title: 'Produto atualizado', description: `"${data.name}" foi atualizado.` });
      return data as Product;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar produto';
      toast({ title: 'Erro ao atualizar produto', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteProduct = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('products_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setProducts(prev => prev.filter(p => p.id !== id));
      toast({ title: 'Produto removido', description: 'O produto foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover produto';
      toast({ title: 'Erro ao remover produto', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { products, loading, error, fetchProducts, createProduct, updateProduct, deleteProduct };
}
