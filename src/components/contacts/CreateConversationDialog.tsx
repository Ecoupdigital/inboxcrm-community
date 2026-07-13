import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Contact } from '@/hooks/useContacts';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

interface Channel {
  id: string;
  type: string;
  provider: string;
  is_active: boolean;
}

interface CreateConversationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: Contact;
  orgId: string;
}

export function CreateConversationDialog({ 
  open, 
  onOpenChange, 
  contact, 
  orgId 
}: CreateConversationDialogProps) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [loading, setLoading] = useState(false);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    if (open && orgId) {
      fetchChannels();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orgId]);

  const fetchChannels = async () => {
    try {
      setChannelsLoading(true);
      const { data, error } = await supabase
        .from('channels_crmecoup')
        .select('*')
        .eq('org_id', orgId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setChannels(data || []);
      
      // Auto-select first channel if available
      if (data && data.length > 0) {
        setSelectedChannelId(data[0].id);
      }
    } catch (error) {
      console.error('Error fetching channels:', error);
      toast({
        title: "Erro ao carregar canais",
        description: "Não foi possível carregar os canais disponíveis.",
        variant: "destructive",
      });
    } finally {
      setChannelsLoading(false);
    }
  };

  const handleCreateConversation = async () => {
    if (!selectedChannelId) return;

    setLoading(true);
    try {
      // Primeiro, verificar se já existe uma conversa para este contato neste canal
      const { data: existingConversation, error: checkError } = await supabase
        .from('conversations_crmecoup')
        .select('id, status')
        .eq('contact_id', contact.id)
        .eq('channel_id', selectedChannelId)
        .maybeSingle();

      if (checkError && checkError.code !== 'PGRST116') {
        throw checkError;
      }

      if (existingConversation) {
        // Conversa já existe, redirecionar para ela
        toast({
          title: "Conversa já existe!",
          description: `Redirecionando para a conversa existente com ${contact.name || contact.email}.`,
        });

        onOpenChange(false);
        window.location.href = `/app/inbox?conversation=${existingConversation.id}`;
        return;
      }

      // Se não existe, criar nova conversa
      const { data, error } = await supabase
        .from('conversations_crmecoup')
        .insert({
          contact_id: contact.id,
          channel_id: selectedChannelId,
          org_id: orgId,
          status: 'open'
        })
        .select()
        .single();

      if (error) {
        // Se ainda assim houver erro de duplicação (race condition), buscar a conversa
        if (error.code === '23505') {
          const { data: retryData } = await supabase
            .from('conversations_crmecoup')
            .select('id')
            .eq('contact_id', contact.id)
            .eq('channel_id', selectedChannelId)
            .single();

          if (retryData) {
            toast({
              title: "Conversa encontrada!",
              description: `Redirecionando para a conversa com ${contact.name || contact.email}.`,
            });
            onOpenChange(false);
            window.location.href = `/app/inbox?conversation=${retryData.id}`;
            return;
          }
        }
        throw error;
      }

      toast({
        title: "Conversa criada!",
        description: `Nova conversa iniciada com ${contact.name || contact.email}.`,
      });

      onOpenChange(false);

      // Redirect to inbox with this conversation
      window.location.href = `/app/inbox?conversation=${data.id}`;
    } catch (error) {
      console.error('Error creating conversation:', error);
      toast({
        title: "Erro ao criar conversa",
        description: "Ocorreu um erro ao iniciar a conversa. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const getChannelLabel = (channel: Channel) => {
    return `${channel.type.toUpperCase()} - ${channel.provider}`;
  };

  // Early return DEPOIS dos hooks (rules-of-hooks): contact pode alternar
  // null<->set entre renders; hook condicional quebra a ordem.
  if (!contact) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>Iniciar Conversa</DialogTitle>
          <DialogDescription>
            Inicie uma nova conversa com {contact.name || contact.email}.
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>Canal de Comunicação</Label>
            {channelsLoading ? (
              <div className="flex items-center justify-center p-4">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary"></div>
              </div>
            ) : channels.length === 0 ? (
              <div className="text-center p-4 text-muted-foreground">
                <p className="text-sm">Nenhum canal ativo encontrado.</p>
                <p className="text-xs mt-1">Configure um canal primeiro.</p>
              </div>
            ) : (
              <Select value={selectedChannelId} onValueChange={setSelectedChannelId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um canal" />
                </SelectTrigger>
                <SelectContent>
                  {channels.map((channel) => (
                    <SelectItem key={channel.id} value={channel.id}>
                      {getChannelLabel(channel)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {contact.phone && (
            <div className="bg-muted/50 p-3 rounded-lg">
              <p className="text-sm text-muted-foreground">
                <strong>Telefone:</strong> {contact.phone}
              </p>
            </div>
          )}
          
          {contact.email && (
            <div className="bg-muted/50 p-3 rounded-lg">
              <p className="text-sm text-muted-foreground">
                <strong>E-mail:</strong> {contact.email}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button 
            onClick={handleCreateConversation}
            disabled={loading || !selectedChannelId || channels.length === 0}
          >
            {loading ? 'Criando...' : 'Iniciar Conversa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}