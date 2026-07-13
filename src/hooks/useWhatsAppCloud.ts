import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface ConnectPayload {
  code: string;
  phone_number_id?: string;
  waba_id: string;
  business_id?: string;
}

interface ManualConnectPayload {
  access_token: string;
  phone_number_id: string;
  waba_id: string;
  business_id?: string;
  app_id?: string;
  app_secret?: string;
}

interface ConnectResponse {
  success: boolean;
  channel_id: string;
  display_phone_number: string;
  verified_name: string;
  quality_rating: string;
  status: string;
  subscribe_error?: string | null;
  register_error?: string | null;
  manual_webhook_setup_required?: boolean;
  webhook_callback_url?: string;
  webhook_verify_token?: string;
}

export function useWhatsAppCloud() {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const { currentOrganization } = useOrganizationContext();

  async function connect(payload: ConnectPayload): Promise<ConnectResponse | null> {
    if (!currentOrganization?.id) {
      toast({ title: 'Organizacao nao carregada', variant: 'destructive' });
      return null;
    }
    try {
      setLoading(true);
      const { data, error } = await supabase.functions.invoke('whatsapp-cloud-oauth', {
        body: { ...payload, org_id: currentOrganization.id },
      });
      if (error) throw error;
      const resp = data as ConnectResponse;
      toast({
        title: 'WhatsApp Oficial conectado',
        description: `${resp.verified_name || resp.display_phone_number} | qualidade: ${resp.quality_rating}`,
      });
      if (resp.subscribe_error) {
        toast({ title: 'Aviso: webhook nao registrado', description: resp.subscribe_error, variant: 'destructive' });
      }
      return resp;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[useWhatsAppCloud connect]', err);
      toast({ title: 'Erro ao conectar WhatsApp Oficial', description: errMsg, variant: 'destructive' });
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function connectManual(payload: ManualConnectPayload): Promise<ConnectResponse | null> {
    if (!currentOrganization?.id) {
      toast({ title: 'Organizacao nao carregada', variant: 'destructive' });
      return null;
    }
    try {
      setLoading(true);
      const { data, error } = await supabase.functions.invoke('whatsapp-cloud-connect-manual', {
        body: { ...payload, org_id: currentOrganization.id },
      });
      if (error) throw error;
      const resp = data as ConnectResponse;
      toast({
        title: 'WhatsApp Oficial conectado',
        description: `${resp.verified_name || resp.display_phone_number} | qualidade: ${resp.quality_rating}`,
      });
      if (resp.subscribe_error) {
        toast({ title: 'Aviso: webhook nao registrado', description: resp.subscribe_error, variant: 'destructive' });
      }
      if (resp.register_error) {
        toast({ title: 'Aviso: phone nao registrado', description: resp.register_error, variant: 'destructive' });
      }
      return resp;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[useWhatsAppCloud connectManual]', err);
      toast({ title: 'Erro ao conectar manualmente', description: errMsg, variant: 'destructive' });
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function syncTemplates(channelId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase.functions.invoke('whatsapp-cloud-templates-sync', { body: { channel_id: channelId } });
      if (error) throw error;
      const count = (data as { count?: number })?.count ?? 0;
      toast({ title: 'Templates sincronizados', description: `${count} templates atualizados.` });
      return true;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast({ title: 'Erro ao sincronizar templates', description: errMsg, variant: 'destructive' });
      return false;
    }
  }

  async function disconnect(channelId: string): Promise<boolean> {
    try {
      const { error } = await supabase.from('channels_crmecoup').update({ is_active: false }).eq('id', channelId);
      if (error) throw error;
      toast({ title: 'Canal desconectado' });
      return true;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast({ title: 'Erro ao desconectar', description: errMsg, variant: 'destructive' });
      return false;
    }
  }

  return { loading, connect, connectManual, syncTemplates, disconnect };
}
