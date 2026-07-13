/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface Contact {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  external_id?: string;
  org_id: string;
  attributes_json?: any;
  created_at: string;
  updated_at: string;
}

/**
 * PERF-03 (Fase 79): `options.enabled` permite consumidores carregarem a lista
 * completa de contatos SÓ quando precisam (ex: diálogo de import aberto), em vez de
 * baixar todos os contatos da org no mount. Default `true` = comportamento anterior
 * (backward-compat para todos os consumidores existentes).
 */
export function useContacts(options?: { enabled?: boolean }) {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const queryClient = useQueryClient();
  const orgId = currentOrganization?.id;

  const queryKey = useMemo(() => ['contacts', orgId], [orgId]);

  const {
    data: contacts = [],
    isLoading: loading,
    error: queryError,
    refetch,
  } = useQuery<Contact[]>({
    queryKey,
    enabled: (options?.enabled ?? true) && !!user && !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('contacts_crmecoup')
        .select('*')
        .eq('org_id', orgId!)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return (data || []) as Contact[];
    },
  });

  const createContactMutation = useMutation({
    mutationFn: async (
      contactData: Omit<Contact, 'id' | 'created_at' | 'updated_at'>
    ) => {
      const { data, error } = await supabase
        .from('contacts_crmecoup')
        .insert({ ...contactData, org_id: contactData.org_id ?? orgId })
        .select()
        .single();

      if (error) throw error;
      return data as Contact;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts', orgId] });
    },
  });

  const updateContactMutation = useMutation({
    mutationFn: async ({
      id,
      updates,
    }: {
      id: string;
      updates: Partial<Contact>;
    }) => {
      const { data, error } = await supabase
        .from('contacts_crmecoup')
        .update(updates)
        .eq('id', id)
        .eq('org_id', orgId!)
        .select()
        .single();

      if (error) throw error;
      return data as Contact;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts', orgId] });
    },
  });

  const deleteContactMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('contacts_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId!);

      if (error) throw error;
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['contacts', orgId] });
    },
  });

  // Wrappers que preservam a assinatura usada pelos consumidores existentes:
  //   createContact(contactData)
  //   updateContact(id, updates)
  //   deleteContact(id)
  const createContact = async (
    contactData: Omit<Contact, 'id' | 'created_at' | 'updated_at'>
  ) => {
    return createContactMutation.mutateAsync(contactData);
  };

  const updateContact = async (id: string, updates: Partial<Contact>) => {
    return updateContactMutation.mutateAsync({ id, updates });
  };

  const deleteContact = async (id: string) => {
    return deleteContactMutation.mutateAsync(id);
  };

  return {
    contacts,
    loading,
    error: queryError ? (queryError as Error).message : null,
    fetchContacts: refetch,
    refetch,
    createContact,
    updateContact,
    deleteContact,
  };
}
