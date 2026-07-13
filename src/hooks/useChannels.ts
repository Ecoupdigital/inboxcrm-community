/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

export interface Channel {
  id: string;
  type: string;
  provider: string;
  is_active: boolean;
  config_json: any;
  org_id: string;
  created_at: string;
  updated_at: string;
}

export const useChannels = () => {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  const orgId = currentOrganization?.id || null;

  useEffect(() => {
    if (orgId) {
      fetchChannels();
    } else {
      setChannels([]);
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  const fetchChannels = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const { data, error } = await supabase
        .from('channels_crmecoup')
        .select('id, type, provider, is_active, config_json, org_id, created_at, updated_at')
        .eq('org_id', orgId!)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setChannels(data || []);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Erro ao carregar canais';
      setError(errorMessage);
      console.error('Error fetching channels:', err);
    } finally {
      setLoading(false);
    }
  };

  const createChannel = async (channelData: Omit<Channel, 'id' | 'created_at' | 'updated_at' | 'org_id'>) => {
    try {
      const { data, error } = await supabase
        .from('channels_crmecoup')
        .insert({
          ...channelData,
          org_id: orgId!
        })
        .select()
        .single();

      if (error) throw error;

      setChannels(prev => [data, ...prev]);
      toast({
        title: "Canal criado!",
        description: "O canal foi criado com sucesso.",
      });
      
      return data;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Erro ao criar canal';
      toast({
        title: "Erro ao criar canal",
        description: errorMessage,
        variant: "destructive",
      });
      throw err;
    }
  };

  const updateChannel = async (id: string, updates: Partial<Channel>) => {
    try {
      const { data, error } = await supabase
        .from('channels_crmecoup')
        .update(updates)
        .eq('id', id)
        .eq('org_id', orgId!)
        .select()
        .single();

      if (error) throw error;

      setChannels(prev => prev.map(channel => 
        channel.id === id ? { ...channel, ...data } : channel
      ));

      toast({
        title: "Canal atualizado!",
        description: "O canal foi atualizado com sucesso.",
      });
      
      return data;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Erro ao atualizar canal';
      toast({
        title: "Erro ao atualizar canal",
        description: errorMessage,
        variant: "destructive",
      });
      throw err;
    }
  };

  const deleteChannel = async (id: string) => {
    try {
      const { error } = await supabase
        .from('channels_crmecoup')
        .delete()
        .eq('id', id)
        .eq('org_id', orgId!);

      if (error) throw error;

      setChannels(prev => prev.filter(channel => channel.id !== id));
      toast({
        title: "Canal removido!",
        description: "O canal foi removido com sucesso.",
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Erro ao remover canal';
      toast({
        title: "Erro ao remover canal",
        description: errorMessage,
        variant: "destructive",
      });
      throw err;
    }
  };

  const toggleChannelStatus = async (id: string, is_active: boolean) => {
    await updateChannel(id, { is_active });
  };

  return {
    channels,
    loading,
    error,
    orgId,
    fetchChannels,
    createChannel,
    updateChannel,
    deleteChannel,
    toggleChannelStatus
  };
};