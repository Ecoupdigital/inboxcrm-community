import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageSquare, Send, Loader2, Phone, LayoutTemplate } from "lucide-react";
import { useChannels } from "@/hooks/useChannels";
import { useOrganizationContext } from "@/contexts/OrganizationContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { normalizePhoneNumber, getPhoneVariations, validateBrazilianPhone } from "@/lib/phoneUtils";
import { WhatsAppCloudTemplatePicker } from "./WhatsAppCloudTemplatePicker";
import { GupshupTemplatePicker } from "./GupshupTemplatePicker";

interface CreateConversationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConversationCreated?: () => void;
}

/** Tipos de canais suportados para nova conversa */
const SENDABLE_TYPES = ['whatsapp', 'whatsapp_cloud', 'whatsapp_gupshup'] as const;

function channelLabel(type: string, provider: string, instanceName?: string): string {
  if (type === 'whatsapp_cloud') return `WhatsApp Oficial (Cloud) — ${instanceName || provider}`;
  if (type === 'whatsapp_gupshup') return `WhatsApp Oficial (Gupshup) — ${instanceName || provider}`;
  return `WhatsApp (UazAPI) — ${instanceName || provider}`;
}

export function CreateConversationDialog({
  open,
  onOpenChange,
  onConversationCreated,
}: CreateConversationDialogProps) {
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [selectedChannelId, setSelectedChannelId] = useState("");
  const [loading, setLoading] = useState(false);

  // Estado para o template picker (canais oficiais)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [createdConversation, setCreatedConversation] = useState<{
    id: string;
    phone: string;
  } | null>(null);

  const { channels, loading: channelsLoading } = useChannels();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();

  // Incluir canais oficiais (cloud, gupshup) alem do UazAPI
  const sendableChannels = channels.filter(
    (c) => c.is_active && SENDABLE_TYPES.includes(c.type as (typeof SENDABLE_TYPES)[number])
  );

  const selectedChannel = sendableChannels.find((c) => c.id === selectedChannelId) ?? null;
  const isOfficial =
    selectedChannel?.type === 'whatsapp_cloud' ||
    selectedChannel?.type === 'whatsapp_gupshup';

  // Auto-select first available channel
  useEffect(() => {
    if (sendableChannels.length > 0 && !selectedChannelId) {
      setSelectedChannelId(sendableChannels[0].id);
    }
  }, [sendableChannels, selectedChannelId]);

  // Reset ao fechar
  useEffect(() => {
    if (!open) {
      setPhone("");
      setMessage("");
      setCreatedConversation(null);
      setTemplatePickerOpen(false);
    }
  }, [open]);

  const formatPhoneNumber = normalizePhoneNumber;
  const validatePhone = validateBrazilianPhone;

  /** Cria/reutiliza contato + conversa. Retorna { conversationId, formattedPhone }. */
  const upsertContactAndConversation = async () => {
    const formattedPhone = formatPhoneNumber(phone);

    if (!currentOrganization?.id) throw new Error('Organizacao nao encontrada');
    const orgId = currentOrganization.id;

    // Contato
    let contact;
    const phoneVariations = getPhoneVariations(formattedPhone);
    const { data: existingContacts } = await supabase
      .from('contacts_crmecoup')
      .select('*')
      .in('phone', phoneVariations)
      .eq('org_id', orgId);

    if (existingContacts?.[0]) {
      contact = existingContacts[0];
    } else {
      const { data: newContact, error: contactError } = await supabase
        .from('contacts_crmecoup')
        .insert({
          phone: formattedPhone,
          name: `Contato ${formattedPhone.slice(-4)}`,
          org_id: orgId,
          external_id: phone,
        })
        .select()
        .single();
      if (contactError) throw contactError;
      contact = newContact;
    }

    // Conversa
    let conversation;
    const { data: existingConversation } = await supabase
      .from('conversations_crmecoup')
      .select('*')
      .eq('contact_id', contact.id)
      .eq('channel_id', selectedChannelId)
      .maybeSingle();

    if (existingConversation) {
      conversation = existingConversation;
      const needsRevive =
        conversation.status === 'closed' || conversation.deleted_at != null;
      if (needsRevive) {
        const { error: updateError } = await supabase
          .from('conversations_crmecoup')
          .update({ status: 'open', deleted_at: null })
          .eq('id', conversation.id);
        if (updateError) throw updateError;
        conversation = { ...conversation, status: 'open', deleted_at: null };
      }
    } else {
      const { data: newConversation, error: conversationError } = await supabase
        .from('conversations_crmecoup')
        .insert({
          contact_id: contact.id,
          channel_id: selectedChannelId,
          status: 'open',
          org_id: orgId,
        })
        .select()
        .single();
      if (conversationError) throw conversationError;
      conversation = newConversation;
    }

    return { conversationId: conversation.id, formattedPhone };
  };

  // === Canal oficial: preparar conversa e abrir template picker ===
  const handleOpenTemplatePicker = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!phone.trim() || !selectedChannelId) {
      toast({
        title: 'Campos obrigatorios',
        description: 'Preencha o numero e selecione um canal.',
        variant: 'destructive',
      });
      return;
    }

    if (!validatePhone(phone)) {
      toast({
        title: 'Numero invalido',
        description: 'Digite um numero de telefone valido (com DDD).',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    try {
      const { conversationId, formattedPhone } = await upsertContactAndConversation();
      setCreatedConversation({ id: conversationId, phone: formattedPhone });
      setTemplatePickerOpen(true);
    } catch (error) {
      toast({
        title: 'Erro ao preparar conversa',
        description: error instanceof Error ? error.message : 'Erro inesperado',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Chamado quando template foi enviado com sucesso
  const handleTemplateSent = () => {
    setTemplatePickerOpen(false);
    onOpenChange(false);
    onConversationCreated?.();
  };

  // === Canal UazAPI: fluxo original (textarea + uazapi-send) ===
  const handleSubmitUazapi = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!phone.trim() || !message.trim() || !selectedChannelId) {
      toast({
        title: 'Campos obrigatorios',
        description: 'Preencha todos os campos para iniciar a conversa.',
        variant: 'destructive',
      });
      return;
    }

    if (!validatePhone(phone)) {
      toast({
        title: 'Numero invalido',
        description: 'Digite um numero de telefone valido (com DDD).',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    try {
      const { conversationId, formattedPhone } = await upsertContactAndConversation();

      // Gravar mensagem
      const { data: messageData, error: messageError } = await supabase
        .from('messages_crmecoup')
        .insert({
          conversation_id: conversationId,
          org_id: currentOrganization!.id,
          contact_id: (await supabase
            .from('conversations_crmecoup')
            .select('contact_id')
            .eq('id', conversationId)
            .single()).data?.contact_id,
          body: message,
          direction: 'out',
          status: 'queued',
        })
        .select()
        .single();
      if (messageError) throw messageError;

      // Enviar via uazapi
      try {
        const { data: sendResult, error: sendError } = await supabase.functions.invoke(
          'uazapi-send',
          { body: { channel_id: selectedChannelId, phone: formattedPhone, message } }
        );

        await supabase
          .from('messages_crmecoup')
          .update({
            status: sendError ? 'failed' : 'sent',
            provider_message_id: sendResult?.uazapi_response?.id ?? null,
            error_json: sendError ?? null,
          })
          .eq('id', messageData.id);

        if (sendError) {
          toast({
            title: 'Conversa criada, mensagem nao enviada',
            description: 'A conversa foi criada, mas houve erro ao enviar via WhatsApp.',
            variant: 'destructive',
          });
        }
      } catch (providerError) {
        await supabase
          .from('messages_crmecoup')
          .update({
            status: 'failed',
            error_json: { error: providerError instanceof Error ? providerError.message : String(providerError) },
          })
          .eq('id', messageData.id);

        toast({
          title: 'Conversa criada, erro no envio',
          description: 'A conversa foi criada, mas houve erro ao enviar via WhatsApp.',
          variant: 'destructive',
        });
      }

      setPhone('');
      setMessage('');
      onOpenChange(false);
      onConversationCreated?.();
    } catch (error) {
      toast({
        title: 'Erro ao criar conversa',
        description: error instanceof Error ? error.message : 'Erro inesperado.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handlePhoneChange = (value: string) => {
    let formatted = value.replace(/\D/g, '');
    if (formatted.length <= 11) {
      if (formatted.length >= 2) formatted = formatted.replace(/(\d{2})(\d)/, '($1) $2');
      if (formatted.length >= 7) formatted = formatted.replace(/(\d{4,5})(\d{4})$/, '$1-$2');
    } else {
      if (formatted.startsWith('55') && formatted.length <= 13) {
        const withoutCountry = formatted.slice(2);
        if (withoutCountry.length >= 2) {
          formatted = '+55 (' + withoutCountry.slice(0, 2) + ') ' + withoutCountry.slice(2);
        }
        if (withoutCountry.length >= 7) {
          formatted = formatted.replace(/(\d{4,5})(\d{4})$/, '$1-$2');
        }
      }
    }
    setPhone(formatted);
  };

  const isUazapi = selectedChannel?.type === 'whatsapp';
  const submitDisabled =
    loading ||
    !phone.trim() ||
    !selectedChannelId ||
    (isUazapi && !message.trim());

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-primary" />
              Nova Conversa
            </DialogTitle>
          </DialogHeader>

          <form
            onSubmit={isOfficial ? handleOpenTemplatePicker : handleSubmitUazapi}
            className="space-y-4"
          >
            {/* Canal */}
            <div className="space-y-2">
              <Label htmlFor="channel">Canal</Label>
              <Select
                value={selectedChannelId}
                onValueChange={setSelectedChannelId}
                disabled={channelsLoading || sendableChannels.length === 0}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um canal" />
                </SelectTrigger>
                <SelectContent>
                  {sendableChannels.map((channel) => (
                    <SelectItem key={channel.id} value={channel.id}>
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-green-500" />
                        <span>
                          {channelLabel(
                            channel.type,
                            channel.provider,
                            channel.config_json?.instance_name
                          )}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {sendableChannels.length === 0 && !channelsLoading && (
                <p className="text-sm text-muted-foreground">
                  Nenhum canal de WhatsApp ativo encontrado.
                </p>
              )}
            </div>

            {/* Numero */}
            <div className="space-y-2">
              <Label htmlFor="phone">Numero do WhatsApp</Label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  id="phone"
                  type="tel"
                  placeholder="(11) 99999-9999"
                  value={phone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  className="pl-10"
                  maxLength={20}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Digite o numero com DDD. O codigo do pais (+55) sera adicionado automaticamente.
              </p>
            </div>

            {/* Mensagem: apenas para canal UazAPI */}
            {!isOfficial && (
              <div className="space-y-2">
                <Label htmlFor="message">Mensagem</Label>
                <Textarea
                  id="message"
                  placeholder="Digite sua mensagem..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  maxLength={1000}
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Esta sera a primeira mensagem da conversa</span>
                  <span>{message.length}/1000</span>
                </div>
              </div>
            )}

            {/* Info para canal oficial */}
            {isOfficial && (
              <div className="rounded-md bg-muted/50 border border-border px-3 py-2 text-sm text-muted-foreground">
                Canais oficiais (Cloud/Gupshup) exigem um template aprovado para a primeira mensagem. Clique em "Escolher Template" para continuar.
              </div>
            )}

            {/* Acoes */}
            <div className="flex justify-end gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={loading}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={submitDisabled} className="min-w-[140px]">
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Aguarde...
                  </>
                ) : isOfficial ? (
                  <>
                    <LayoutTemplate className="w-4 h-4 mr-2" />
                    Escolher Template
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 mr-2" />
                    Iniciar Conversa
                  </>
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Template picker para canal WhatsApp Cloud */}
      {createdConversation && selectedChannel?.type === 'whatsapp_cloud' && (
        <WhatsAppCloudTemplatePicker
          open={templatePickerOpen}
          onOpenChange={(v) => {
            setTemplatePickerOpen(v);
            if (!v) setCreatedConversation(null);
          }}
          channelId={selectedChannelId}
          conversationId={createdConversation.id}
          to={createdConversation.phone}
          onSent={handleTemplateSent}
        />
      )}

      {/* Template picker para canal Gupshup */}
      {createdConversation && selectedChannel?.type === 'whatsapp_gupshup' && (
        <GupshupTemplatePicker
          open={templatePickerOpen}
          onOpenChange={(v) => {
            setTemplatePickerOpen(v);
            if (!v) setCreatedConversation(null);
          }}
          channelId={selectedChannelId}
          conversationId={createdConversation.id}
          toPhone={createdConversation.phone}
          onSent={handleTemplateSent}
        />
      )}
    </>
  );
}
