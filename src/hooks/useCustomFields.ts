/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export type FieldType = 'text' | 'number' | 'date' | 'select' | 'multiselect' | 'boolean' | 'url' | 'email' | 'phone';
export type EntityType = 'lead' | 'deal';

export interface CustomField {
  id: string;
  org_id: string;
  name: string;
  field_type: FieldType;
  entity_type: EntityType;
  description: string | null;
  is_private: boolean;
  is_always_visible: boolean;
  group_name: string | null;
  position: number;
  options: string[] | null;
  created_at: string;
}

export type CustomFieldInsert = Omit<CustomField, 'id' | 'org_id' | 'created_at'>;
export type CustomFieldUpdate = Partial<CustomFieldInsert>;

export function useCustomFields() {
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id ?? null;

  const fetchCustomFields = useCallback(async () => {
    if (!orgId) { setCustomFields([]); setLoading(false); return; }
    try {
      setLoading(true);
      setError(null);
      const { data, error: err } = await (supabase as any)
        .from('custom_fields_crmecoup')
        .select('id, org_id, name, field_type, entity_type, description, is_private, is_always_visible, group_name, position, options, created_at')
        .eq('org_id', orgId)
        .order('position', { ascending: true });
      if (err) throw err;
      setCustomFields(data ?? []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar campos personalizados';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => { fetchCustomFields(); }, [fetchCustomFields]);

  const createCustomField = async (payload: CustomFieldInsert) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('custom_fields_crmecoup')
        .insert({ ...payload, org_id: orgId })
        .select()
        .single();
      if (err) throw err;
      setCustomFields(prev => [...prev, data]);
      toast({ title: 'Campo criado', description: `"${data.name}" foi criado com sucesso.` });
      return data as CustomField;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar campo';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const updateCustomField = async (id: string, payload: CustomFieldUpdate) => {
    try {
      const { data, error: err } = await (supabase as any)
        .from('custom_fields_crmecoup')
        .update(payload)
        .eq('id', id)
        .eq('org_id', orgId)
        .select()
        .single();
      if (err) throw err;
      setCustomFields(prev => prev.map(f => (f.id === id ? { ...f, ...data } : f)));
      toast({ title: 'Campo atualizado', description: `"${data.name}" foi atualizado.` });
      return data as CustomField;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar campo';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const deleteCustomField = async (id: string) => {
    try {
      const { error: err } = await (supabase as any)
        .from('custom_fields_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId);
      if (err) throw err;
      setCustomFields(prev => prev.filter(f => f.id !== id));
      toast({ title: 'Campo removido', description: 'O campo foi removido com sucesso.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao remover campo';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  const reorderFields = async (entityType: EntityType, orderedIds: string[]) => {
    try {
      const updates = orderedIds.map((id, index) =>
        (supabase as any)
          .from('custom_fields_crmecoup')
          .update({ position: index })
          .eq('id', id)
          .eq('org_id', orgId)
      );
      await Promise.all(updates);
      setCustomFields(prev => {
        const otherFields = prev.filter(f => f.entity_type !== entityType);
        const reordered = orderedIds
          .map(id => prev.find(f => f.id === id))
          .filter(Boolean)
          .map((f, i) => ({ ...f!, position: i }));
        return [...otherFields, ...reordered].sort((a, b) => a.position - b.position);
      });
      toast({ title: 'Ordem atualizada', description: 'A ordem dos campos foi salva.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao reordenar campos';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
      throw err;
    }
  };

  return { customFields, loading, error, fetchCustomFields, createCustomField, updateCustomField, deleteCustomField, reorderFields };
}
