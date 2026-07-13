import { useState, useEffect } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';
import type { Channel } from '@/hooks/useChannels';

interface DeleteChannelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: Channel | null;
  onDeleted: () => void;
}

export function DeleteChannelDialog({ open, onOpenChange, channel, onDeleted }: DeleteChannelDialogProps) {
  const [deleteMessages, setDeleteMessages] = useState(false);
  const [loading, setLoading] = useState(false);
  const [conversationCount, setConversationCount] = useState<number>(0);
  const [loadingCount, setLoadingCount] = useState(false);
  const { toast } = useToast();

  // ONDA0 GES-CH-01: carregar contagem real de conversas ao abrir
  useEffect(() => {
    if (!open || !channel) {
      setConversationCount(0);
      return;
    }
    setLoadingCount(true);
    void (async () => {
      try {
        const { count } = await supabase
          .from('conversations_crmecoup')
          .select('id', { count: 'exact', head: true })
          .eq('channel_id', channel.id);
        setConversationCount(count ?? 0);
      } catch {
        setConversationCount(0);
      } finally {
        setLoadingCount(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, channel?.id]);

  const handleOpenChange = (isOpen: boolean) => {
    onOpenChange(isOpen);
    if (!isOpen) {
      setDeleteMessages(false);
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!channel || loading) return;

    setLoading(true);
    try {
      const isUazApi = channel.provider === 'UazAPI' && channel.type === 'whatsapp';

      if (isUazApi) {
        // UazAPI: routes through Edge Function (handles UazAPI instance teardown +
        // optional message/conversation cleanup with service role).
        const { data, error } = await supabase.functions.invoke('uazapi-instance', {
          body: {
            action: 'delete-with-data',
            channel_id: channel.id,
            delete_messages: deleteMessages,
          },
        });

        if (error) throw error;
        if (data?.error) throw new Error(data.error);

        const deleted = data?.deleted || {};
        const parts: string[] = ['Canal removido'];
        if (deleteMessages && (deleted.messages || deleted.conversations)) {
          parts.push(`${deleted.messages || 0} mensagens e ${deleted.conversations || 0} conversas excluídas`);
        }
        if (deleted.uazapi_instance) {
          parts.push('instância UazAPI removida');
        }

        toast({
          title: 'Canal excluído',
          description: parts.join('. ') + '.',
        });
      } else if (deleteMessages) {
        // Non-UazAPI channels (whatsapp_cloud, gupshup, instagram, etc.) with optional
        // message/conversation cleanup: client-side delete via RLS. FKs handle the rest:
        // - conversations_crmecoup.channel_id ON DELETE CASCADE drops conversations when
        //   the channel goes, but we delete them upfront so we can report counts.
        // - messages_crmecoup.conversation_id ON DELETE CASCADE drops messages when their
        //   conversation goes.
        // - whatsapp_cloud_templates / whatsapp_cloud_webhook_events / gupshup_* all
        //   reference channels_crmecoup with ON DELETE CASCADE.
        const { data: convRows, error: convFetchErr } = await supabase
          .from('conversations_crmecoup')
          .select('id')
          .eq('channel_id', channel.id);
        if (convFetchErr) throw convFetchErr;

        const conversationIds = (convRows || []).map((c: { id: string }) => c.id);
        let messagesDeleted = 0;
        let conversationsDeleted = 0;

        if (conversationIds.length > 0) {
          // Delete messages explicitly so we can report a count (CASCADE would also work
          // when the conversation is deleted, but skips the count).
          for (let i = 0; i < conversationIds.length; i += 100) {
            const batch = conversationIds.slice(i, i + 100);
            const { count: msgCount, error: msgErr } = await supabase
              .from('messages_crmecoup')
              .delete({ count: 'exact' })
              .in('conversation_id', batch);
            if (msgErr) throw msgErr;
            messagesDeleted += msgCount || 0;
          }

          const { count: convCount, error: convErr } = await supabase
            .from('conversations_crmecoup')
            .delete({ count: 'exact' })
            .eq('channel_id', channel.id);
          if (convErr) throw convErr;
          conversationsDeleted = convCount || 0;
        }

        // Finally drop the channel (cascades remaining provider-specific tables).
        const { error: chErr } = await supabase
          .from('channels_crmecoup')
          .delete()
          .eq('id', channel.id);
        if (chErr) throw chErr;

        const parts: string[] = ['Canal removido'];
        if (messagesDeleted || conversationsDeleted) {
          parts.push(`${messagesDeleted} mensagens e ${conversationsDeleted} conversas excluídas`);
        }
        toast({
          title: 'Canal excluído',
          description: parts.join('. ') + '.',
        });
      } else {
        // ONDA0 GES-CH-01: Simple delete — FK SET NULL preserva conversas (canal_id vira null).
        const { error } = await supabase
          .from('channels_crmecoup')
          .delete()
          .eq('id', channel.id);

        if (error) throw error;

        toast({
          title: 'Canal removido',
          description: conversationCount > 0
            ? `${conversationCount} conversa(s) preservada(s) — marcadas como "canal removido".`
            : 'O canal foi removido com sucesso.',
        });
      }

      handleOpenChange(false);
      onDeleted();
    } catch (err) {
      console.error('Error deleting channel:', err);
      toast({
        title: 'Erro ao excluir canal',
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const channelName = channel
    ? ((channel.config_json as Record<string, unknown>)?.instance_name as string) || channel.provider
    : '';

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="tracking-tight">excluir canal</AlertDialogTitle>
          <AlertDialogDescription>
            Tem certeza que deseja excluir o canal "{channelName}"?
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="py-3 space-y-3">
          <div className="flex items-start space-x-3 p-3 rounded-lg border border-border/60 bg-muted/30">
            <Checkbox
              id="delete-messages"
              checked={deleteMessages}
              onCheckedChange={(checked) => setDeleteMessages(checked === true)}
              disabled={loading}
            />
            <div className="space-y-1">
              <Label
                htmlFor="delete-messages"
                className="text-sm font-medium leading-none cursor-pointer"
              >
                Também excluir todas as mensagens e conversas deste canal
              </Label>
              <p className="text-xs text-muted-foreground">
                {deleteMessages
                  ? `As ${loadingCount ? '...' : conversationCount} conversa(s) e todas as suas mensagens serão APAGADAS permanentemente.`
                  : `As ${loadingCount ? '...' : conversationCount} conversa(s) existentes serão mantidas no inbox (marcadas como "canal removido"). Não será possível responder por elas.`}
              </p>
            </div>
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>
            cancelar
          </AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={loading}
           
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                excluindo...
              </>
            ) : (
              'excluir'
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
