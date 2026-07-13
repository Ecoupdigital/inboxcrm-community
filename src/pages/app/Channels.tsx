/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Plus, Loader2 } from 'lucide-react';
import { useChannels, Channel } from '@/hooks/useChannels';
import { ChannelCard } from '@/components/channels/ChannelCard';
import { WhatsAppCloudChannelCard } from '@/components/channels/WhatsAppCloudChannelCard';
import { GupshupChannelCard } from '@/components/channels/GupshupChannelCard';
import { ChannelForm } from '@/components/channels/ChannelForm';
import { DeleteChannelDialog } from '@/components/channels/DeleteChannelDialog';
import { QRCodeConnectDialog } from '@/components/channels/QRCodeConnectDialog';
import { WhatsAppCloudReconnectDialog } from '@/components/channels/WhatsAppCloudReconnectDialog';
import { useUazApiInstance } from '@/hooks/useUazApiInstance';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useImportContext } from '@/contexts/ImportContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { supabase } from '@/integrations/supabase/client';

export default function Channels() {
  const { channels, loading, fetchChannels, createChannel, updateChannel, toggleChannelStatus } = useChannels();
  const { createInstance, disconnectInstance } = useUazApiInstance();
  const { currentOrganization } = useOrganizationContext();
  const { startImport, status: importStatus } = useImportContext();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [channelToDelete, setChannelToDelete] = useState<Channel | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [connectingChannelId, setConnectingChannelId] = useState<string | null>(null);
  const [connectingInstanceName, setConnectingInstanceName] = useState('');
  const [waclReconnectOpen, setWaclReconnectOpen] = useState(false);
  const [waclReconnectChannel, setWaclReconnectChannel] = useState<Channel | null>(null);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [channelToDisconnect, setChannelToDisconnect] = useState<Channel | null>(null);
  const listPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Polling periodico de status para todos canais UazAPI (30s)
  const refreshUazApiStatuses = useCallback(async () => {
    const uazApiChannels = channels.filter((ch) => {
      if (ch.provider !== 'UazAPI' || ch.type !== 'whatsapp') return false;
      // Fase 82-02: presenca de credencial e tolerante ao token cifrado (token_encrypted)
      // ou legado (token). Pos-backfill o `token` plaintext some; nao depender so dele.
      const cfg = (ch.config_json ?? {}) as Record<string, unknown>;
      return Boolean(cfg.token || cfg.token_encrypted || cfg.is_token_encrypted);
    });
    if (uazApiChannels.length === 0) return;

    const results = await Promise.all(
      uazApiChannels.map(async (ch) => {
        try {
          const { data } = await supabase.functions.invoke('uazapi-instance', {
            body: { action: 'status', channel_id: ch.id },
          });
          if (data?.connection_status && data.connection_status !== (ch.config_json as Record<string, unknown>)?.connection_status) {
            return true;
          }
        } catch {
          // Silenciar erros de polling de background
        }
        return false;
      })
    );

    if (results.some(Boolean)) {
      fetchChannels();
    }
  }, [channels, fetchChannels]);

  useEffect(() => {
    const hasUazApi = channels.some(
      (ch) => ch.provider === 'UazAPI' && ch.type === 'whatsapp'
    );

    if (!hasUazApi) {
      if (listPollingRef.current) clearInterval(listPollingRef.current);
      return;
    }

    refreshUazApiStatuses();
    listPollingRef.current = setInterval(refreshUazApiStatuses, 30000);

    return () => {
      if (listPollingRef.current) {
        clearInterval(listPollingRef.current);
        listPollingRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels.length]);

  const handleCreateChannel = async (data: any) => {
    try {
      setFormLoading(true);
      await createChannel(data);
      setIsFormOpen(false);
    } catch (error) {
      console.error('Error creating channel:', error);
    } finally {
      setFormLoading(false);
    }
  };

  const handleUpdateChannel = async (data: any) => {
    if (!editingChannel) return;

    try {
      setFormLoading(true);
      await updateChannel(editingChannel.id, data);
      setIsFormOpen(false);
      setEditingChannel(null);
    } catch (error) {
      console.error('Error updating channel:', error);
    } finally {
      setFormLoading(false);
    }
  };

  const handleEdit = (channel: Channel) => {
    setEditingChannel(channel);
    setIsFormOpen(true);
  };

  const handleDelete = (id: string) => {
    const ch = channels.find(c => c.id === id) || null;
    setChannelToDelete(ch);
    setDeleteDialogOpen(true);
  };

  const handleDeleteCompleted = () => {
    setDeleteDialogOpen(false);
    setChannelToDelete(null);
    fetchChannels();
  };

  const handleUazApiCreate = async (instanceName: string) => {
    if (!currentOrganization?.id) return;

    setFormLoading(true);
    try {
      const result = await createInstance(currentOrganization.id, instanceName);
      if (result) {
        setIsFormOpen(false);
        setConnectingChannelId(result.channel_id);
        setConnectingInstanceName(instanceName);
        setQrDialogOpen(true);
      }
    } catch (error) {
      console.error('Error creating UazAPI instance:', error);
    } finally {
      setFormLoading(false);
    }
  };

  const handleReconnect = (channel: Channel) => {
    if (channel.type === 'whatsapp_cloud') {
      setWaclReconnectChannel(channel);
      setWaclReconnectOpen(true);
      return;
    }
    setConnectingChannelId(channel.id);
    setConnectingInstanceName(
      ((channel.config_json as Record<string, unknown>)?.instance_name as string) || channel.provider
    );
    setQrDialogOpen(true);
  };

  const handleDisconnect = (channel: Channel) => {
    setChannelToDisconnect(channel);
    setDisconnectDialogOpen(true);
  };

  const confirmDisconnect = async () => {
    if (!channelToDisconnect) return;
    const success = await disconnectInstance(channelToDisconnect.id);
    if (success) {
      fetchChannels();
    }
    setDisconnectDialogOpen(false);
    setChannelToDisconnect(null);
  };

  const handleImportHistory = (channel: Channel) => {
    if (importStatus === 'importing' || importStatus === 'listing') return;
    startImport(channel.id, 7);
  };

  const handleQrConnected = () => {
    setQrDialogOpen(false);
    setConnectingChannelId(null);
    setConnectingInstanceName('');
    fetchChannels();
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingChannel(null);
    // Canais criados via edge function (Embedded Signup / Conectar manualmente)
    // nao passam pelo createChannel do hook — refetch garante que apareçam.
    fetchChannels();
  };

  if (loading) {
    return (
      <AppLayout title="Canais">
        <div className="flex items-center justify-center h-96">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Canais">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[28px] leading-tight tracking-tight text-foreground">
              Canais
            </h1>
            <p className="text-sm text-muted-foreground tracking-tight">
              Configure e gerencie seus canais de comunicação
            </p>
          </div>
          <Button onClick={() => setIsFormOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Novo canal
          </Button>
        </div>

        {channels.length === 0 ? (
          <Card variant="hud">
            <CardContent className="p-12 text-center space-y-3">
              <div className="text-sm font-mono text-muted-foreground">
                // Nenhum canal configurado
              </div>
              <p className="text-sm text-muted-foreground">
                Comece criando seu primeiro canal de comunicação
              </p>
              <div className="pt-2">
                <Button onClick={() => setIsFormOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  Criar primeiro canal
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {channels.map((channel) => (
              channel.type === 'whatsapp_cloud' ? (
                <WhatsAppCloudChannelCard
                  key={channel.id}
                  channel={channel}
                  onToggleStatus={async (id, v) => { await toggleChannelStatus(id, v); }}
                  onReconnect={() => {
                    // Reconectar = abrir form com mesmo provider, que dispara Embedded Signup novamente
                    setEditingChannel(channel);
                    setIsFormOpen(true);
                  }}
                  onDelete={handleDelete}
                />
              ) : channel.type === 'whatsapp_gupshup' ? (
                <GupshupChannelCard
                  key={channel.id}
                  channel={channel}
                  onToggleStatus={async (id, v) => { await toggleChannelStatus(id, v); }}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                />
              ) : (
                <ChannelCard
                  key={channel.id}
                  channel={channel}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  onToggleStatus={toggleChannelStatus}
                  onReconnect={handleReconnect}
                  onDisconnect={handleDisconnect}
                  onImportHistory={handleImportHistory}
                />
              )
            ))}
          </div>
        )}

        <ChannelForm
          open={isFormOpen}
          onOpenChange={handleCloseForm}
          onSubmit={editingChannel ? handleUpdateChannel : handleCreateChannel}
          channel={editingChannel}
          loading={formLoading}
          onUazApiCreate={handleUazApiCreate}
        />

        {connectingChannelId && (
          <QRCodeConnectDialog
            open={qrDialogOpen}
            onOpenChange={(open) => {
              setQrDialogOpen(open);
              if (!open) {
                setConnectingChannelId(null);
                setConnectingInstanceName('');
                fetchChannels();
              }
            }}
            channelId={connectingChannelId}
            instanceName={connectingInstanceName}
            onConnected={handleQrConnected}
          />
        )}

        <WhatsAppCloudReconnectDialog
          open={waclReconnectOpen}
          onOpenChange={(open) => {
            setWaclReconnectOpen(open);
            if (!open) {
              setWaclReconnectChannel(null);
              fetchChannels();
            }
          }}
          channel={waclReconnectChannel}
          onReconnected={fetchChannels}
        />

        <AlertDialog open={disconnectDialogOpen} onOpenChange={setDisconnectDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="tracking-tight">Desconectar instância</AlertDialogTitle>
              <AlertDialogDescription>
                Tem certeza que deseja desconectar a instância "{(channelToDisconnect?.config_json as Record<string, unknown>)?.instance_name as string || 'UazAPI'}"?
                Você precisará escanear um novo QR code para reconectar.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDisconnect}
                className="bg-warning text-warning-foreground hover:bg-warning/90"
              >
                Desconectar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <DeleteChannelDialog
          open={deleteDialogOpen}
          onOpenChange={setDeleteDialogOpen}
          channel={channelToDelete}
          onDeleted={handleDeleteCompleted}
        />
      </div>
    </AppLayout>
  );
}
