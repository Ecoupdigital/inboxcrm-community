/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Contact } from './useContacts';
import { Deal } from './useDeals';

export interface CustomerActivity {
  id: string;
  type: 'message_sent' | 'message_received' | 'deal_created' | 'deal_updated' | 'conversation_assigned' | 'conversation_closed';
  description: string;
  created_at: string;
  metadata?: Record<string, any>;
}

export interface CustomerProfile {
  contact: Contact;
  deals: (Deal & {
    stages_crmecoup?: { name: string; position: number };
    pipelines_crmecoup?: { name: string };
  })[];
  conversations: {
    id: string;
    status: string;
    channel_type: string;
    created_at: string;
    last_message_at: string;
  }[];
  activities: CustomerActivity[];
}

export function useCustomerProfile(contactId?: string) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    if (user && contactId) {
      fetchCustomerProfile();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, contactId]);

  const fetchCustomerProfile = async () => {
    if (!contactId) return;

    try {
      setLoading(true);
      setError(null);

      // Buscar dados do contato
      const { data: contact, error: contactError } = await supabase
        .from('contacts_crmecoup')
        .select('*')
        .eq('id', contactId)
        .single();

      if (contactError) throw contactError;

      // Buscar deals do contato
      const { data: deals, error: dealsError } = await supabase
        .from('deals_crmecoup')
        .select(`
          *,
          stages_crmecoup(name, position),
          pipelines_crmecoup(name)
        `)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false });

      if (dealsError) throw dealsError;

      // Buscar conversas do contato
      const { data: conversations, error: conversationsError } = await supabase
        .from('conversations_crmecoup')
        .select(`
          id,
          status,
          created_at,
          last_message_at,
          channels_crmecoup(type)
        `)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false });

      if (conversationsError) throw conversationsError;

      // Gerar atividades baseadas nos dados existentes
      const activities: CustomerActivity[] = [];

      // Adicionar atividades de deals
      deals?.forEach(deal => {
        activities.push({
          id: `deal-${deal.id}`,
          type: 'deal_created',
          description: `Deal "${deal.title}" criado no valor de ${deal.value ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(deal.value) : 'N/A'}`,
          created_at: deal.created_at,
          metadata: { dealId: deal.id, value: deal.value }
        });
      });

      // Adicionar atividades de conversas
      conversations?.forEach(conversation => {
        activities.push({
          id: `conversation-${conversation.id}`,
          type: 'conversation_assigned',
          description: `Conversa iniciada via ${conversation.channels_crmecoup?.type || 'canal desconhecido'}`,
          created_at: conversation.created_at,
          metadata: { conversationId: conversation.id, channelType: conversation.channels_crmecoup?.type }
        });
      });

      // Ordenar atividades por data
      activities.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      setProfile({
        contact,
        deals: deals || [],
        conversations: (conversations || []).map(conv => ({
          id: conv.id,
          status: conv.status,
          channel_type: conv.channels_crmecoup?.type || 'unknown',
          created_at: conv.created_at,
          last_message_at: conv.last_message_at || conv.created_at
        })),
        activities: activities.slice(0, 20) // Limitar a 20 atividades mais recentes
      } as unknown as CustomerProfile);
    } catch (err) {
      console.error('Error fetching customer profile:', err);
      setError(err instanceof Error ? err.message : 'Error fetching customer profile');
    } finally {
      setLoading(false);
    }
  };

  const updateContact = async (updates: Partial<Contact>) => {
    if (!contactId || !profile) return;

    try {
      const { data, error } = await supabase
        .from('contacts_crmecoup')
        .update(updates)
        .eq('id', contactId)
        .select()
        .single();

      if (error) throw error;

      setProfile(prev => prev ? {
        ...prev,
        contact: { ...prev.contact, ...data }
      } as unknown as CustomerProfile : null);

      return data;
    } catch (err) {
      console.error('Error updating contact:', err);
      throw err;
    }
  };

  const updateDeal = async (dealId: string, updates: Partial<Deal>) => {
    try {
      const { data, error } = await supabase
        .from('deals_crmecoup')
        .update(updates)
        .eq('id', dealId)
        .select(`
          *,
          stages_crmecoup(name, position),
          pipelines_crmecoup(name)
        `)
        .single();

      if (error) throw error;

      setProfile(prev => prev ? {
        ...prev,
        deals: prev.deals.map(deal =>
          deal.id === dealId ? { ...deal, ...data } : deal
        )
      } as unknown as CustomerProfile : null);

      return data;
    } catch (err) {
      console.error('Error updating deal:', err);
      throw err;
    }
  };

  const moveDealToPipeline = async (dealId: string, pipelineId: string, stageId: string) => {
    return await updateDeal(dealId, {
      pipeline_id: pipelineId,
      stage_id: stageId
    });
  };

  return {
    profile,
    loading,
    error,
    fetchCustomerProfile,
    updateContact,
    updateDeal,
    moveDealToPipeline
  };
}
