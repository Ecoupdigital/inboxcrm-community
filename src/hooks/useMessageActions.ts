import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

export interface UseMessageActionsParams {
  channelId?: string;
  channelType?: string; // 'whatsapp', 'whatsapp_cloud', 'ig', etc.
}

export function useMessageActions({ channelId, channelType }: UseMessageActionsParams) {
  const { toast } = useToast();

  const reactToMessage = useCallback(
    async (messageId: string, emoji: string) => {
      if (!channelId) {
        toast({ title: 'Canal nao disponivel', variant: 'destructive' });
        return { success: false };
      }

      // Branch whatsapp_cloud: usar whatsapp-cloud-send com type='reaction'
      if (channelType === 'whatsapp_cloud') {
        // Buscar a mensagem para extrair wamid + a conversa para extrair contact phone
        const { data: msgRow, error: msgErr } = await supabase
          .from('messages_crmecoup')
          .select('provider_message_id, conversation_id')
          .eq('id', messageId)
          .single();

        if (msgErr || !msgRow) {
          toast({ title: 'Mensagem nao encontrada', variant: 'destructive' });
          return { success: false, error: 'Message not found' };
        }
        if (!msgRow.provider_message_id) {
          toast({
            title: 'Reacao indisponivel',
            description: 'Mensagem ainda nao foi confirmada pela Meta (sem wamid).',
            variant: 'destructive',
          });
          return { success: false, error: 'No wamid' };
        }

        const { data: conv, error: convErr } = await supabase
          .from('conversations_crmecoup')
          .select('id, contacts_crmecoup(phone)')
          .eq('id', msgRow.conversation_id)
          .single();

        if (convErr || !conv?.contacts_crmecoup) {
          toast({ title: 'Contato nao encontrado', variant: 'destructive' });
          return { success: false, error: 'Contact not found' };
        }

        const contactPhone = (conv.contacts_crmecoup as { phone?: string }).phone;
        if (!contactPhone) {
          toast({ title: 'Telefone do contato ausente', variant: 'destructive' });
          return { success: false, error: 'Contact phone missing' };
        }

        const { data, error } = await supabase.functions.invoke('whatsapp-cloud-send', {
          body: {
            channel_id: channelId,
            conversation_id: msgRow.conversation_id,
            to: contactPhone,
            type: 'reaction',
            reaction: {
              message_id: msgRow.provider_message_id,
              emoji, // string vazia '' remove a reacao (padrao Meta)
            },
          },
        });

        if (error) {
          const msg =
            (data as { error?: string } | null)?.error || error.message || 'Erro ao reagir';
          toast({ title: 'Falha ao reagir', description: msg, variant: 'destructive' });
          return { success: false, error: msg };
        }
        return { success: true, data };
      }

      // Branch UazAPI (default — comportamento original nao muda)
      const { data, error } = await supabase.functions.invoke('uazapi-react', {
        body: { channel_id: channelId, message_id: messageId, emoji },
      });
      if (error) {
        const msg =
          (data as { error?: string } | null)?.error || error.message || 'Erro ao reagir';
        toast({ title: 'Falha ao reagir', description: msg, variant: 'destructive' });
        return { success: false, error: msg };
      }
      return { success: true, data };
    },
    [channelId, channelType, toast]
  );

  const editMessage = useCallback(
    async (messageId: string, newText: string) => {
      if (!channelId) {
        toast({ title: 'Canal nao disponivel', variant: 'destructive' });
        return { success: false };
      }
      const { data, error } = await supabase.functions.invoke('uazapi-edit', {
        body: { channel_id: channelId, message_id: messageId, new_text: newText },
      });
      if (error) {
        const msg =
          (data as { error?: string } | null)?.error || error.message || 'Erro ao editar';
        toast({ title: 'Falha ao editar', description: msg, variant: 'destructive' });
        return { success: false, error: msg };
      }
      toast({ title: 'Mensagem editada' });
      return { success: true, data };
    },
    [channelId, toast]
  );

  const deleteMessageForAll = useCallback(
    async (messageId: string) => {
      if (!channelId) {
        toast({ title: 'Canal nao disponivel', variant: 'destructive' });
        return { success: false };
      }
      const { data, error } = await supabase.functions.invoke('uazapi-delete', {
        body: { channel_id: channelId, message_id: messageId },
      });
      if (error) {
        const msg =
          (data as { error?: string } | null)?.error || error.message || 'Erro ao apagar';
        toast({ title: 'Falha ao apagar', description: msg, variant: 'destructive' });
        return { success: false, error: msg };
      }
      toast({ title: 'Mensagem apagada para todos' });
      return { success: true, data };
    },
    [channelId, toast]
  );

  const deleteMessageLocal = useCallback(
    async (messageId: string) => {
      const { error } = await supabase
        .from('messages_crmecoup')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', messageId);
      if (error) {
        toast({
          title: 'Falha ao apagar localmente',
          description: error.message,
          variant: 'destructive',
        });
        return { success: false };
      }
      return { success: true };
    },
    [toast]
  );

  const forwardMessage = useCallback(
    async (params: {
      targetConversationId: string;
      targetPhone: string;
      body: string;
      mediaUrl?: string | null;
      mediaType?: string | null;
    }) => {
      if (!channelId) {
        toast({ title: 'Canal nao disponivel', variant: 'destructive' });
        return { success: false };
      }
      // 1) Save local message with is_forwarded=true
      // Resolver org_id e contact_id via conversation (NOT NULL na tabela)
      const { data: conv, error: convErr } = await supabase
        .from('conversations_crmecoup')
        .select('org_id, contact_id')
        .eq('id', params.targetConversationId)
        .single();
      if (convErr || !conv) {
        toast({ title: 'Conversa nao encontrada', variant: 'destructive' });
        return { success: false };
      }
      const { data: newMsg, error: insertErr } = await supabase
        .from('messages_crmecoup')
        .insert({
          conversation_id: params.targetConversationId,
          org_id: conv.org_id,
          contact_id: conv.contact_id,
          body: params.body,
          direction: 'out',
          media_url: params.mediaUrl ?? null,
          media_type: params.mediaType ?? null,
          is_forwarded: true,
          status: 'queued',
        })
        .select()
        .single();
      if (insertErr || !newMsg) {
        toast({
          title: 'Falha ao encaminhar',
          description: insertErr?.message,
          variant: 'destructive',
        });
        return { success: false };
      }

      // 2) Call uazapi-send with forward:true
      const { data, error } = await supabase.functions.invoke('uazapi-send', {
        body: {
          channel_id: channelId,
          phone: params.targetPhone,
          message: params.body,
          media_url: params.mediaUrl,
          media_type: params.mediaType,
          forward: true,
        },
      });
      if (error) {
        const msg =
          (data as { error?: string } | null)?.error || error.message || 'Erro';
        await supabase
          .from('messages_crmecoup')
          .update({ status: 'failed', error_json: { error: msg } })
          .eq('id', newMsg.id);
        toast({ title: 'Falha ao encaminhar', description: msg, variant: 'destructive' });
        return { success: false };
      }

      await supabase
        .from('messages_crmecoup')
        .update({
          status: 'sent',
          provider_message_id:
            (data as { uazapi_response?: { id?: string } } | null)?.uazapi_response?.id || null,
        })
        .eq('id', newMsg.id);

      return { success: true, messageId: newMsg.id };
    },
    [channelId, toast]
  );

  return {
    reactToMessage,
    editMessage,
    deleteMessageForAll,
    deleteMessageLocal,
    forwardMessage,
  };
}
