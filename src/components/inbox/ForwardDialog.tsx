import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Forward } from 'lucide-react';
import { Message } from '@/hooks/useMessages';
import { Conversation } from '@/hooks/useConversations';
import { ContactAvatar } from '@/components/ui/contact-avatar';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface ForwardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: Message | null;
  conversations: Conversation[];
  onForward: (targetConversation: Conversation, message: Message) => Promise<void>;
}

export function ForwardDialog({
  open,
  onOpenChange,
  message,
  conversations,
  onForward,
}: ForwardDialogProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  // Reset local state when dialog closes/reopens
  useEffect(() => {
    if (!open) {
      setSearch('');
      setSelected(null);
      setSending(false);
    }
  }, [open]);

  // Escapa chars significativos do PostgREST .or()/ilike (,()* e \) — evita quebra/manipulação
  // do filtro quando o usuário digita esses chars (mesma proteção do ContactCombobox RV-002).
  const q = search.trim().replace(/[,()*\\]/g, ' ');

  // RV-001: busca server-side ao digitar — independe do array `conversations` (que, com a flag
  // inbox_paged_only ON, traz só as páginas carregadas). Sem termo, mostra a lista recebida (recentes).
  const { data: serverResults = [] } = useQuery({
    queryKey: ['forward-search', orgId, q],
    enabled: open && !!orgId && q.length >= 2,
    staleTime: 10_000,
    queryFn: async (): Promise<Conversation[]> => {
      const { data, error } = await supabase
        .from('conversations_crmecoup')
        .select('id, channel_id, contacts_crmecoup!inner(id, name, phone, avatar_url, avatar_preview_url, avatar_cached_at), channels_crmecoup(provider)')
        .eq('org_id', orgId!)
        .is('deleted_at', null)
        .or(`name.ilike.%${q}%,phone.ilike.%${q}%`, { referencedTable: 'contacts_crmecoup' })
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(30);
      if (error) throw error;
      return (data as unknown as Conversation[]) || [];
    },
  });

  const filtered = useMemo(() => {
    const ql = q.toLowerCase();
    if (!ql) return conversations;
    // Com >=2 chars usa o resultado server-side (cobre conversas fora das páginas carregadas);
    // <2 chars cai no filtro client-side sobre a lista recebida.
    if (q.length >= 2) return serverResults;
    return conversations.filter((c) => {
      const name = c.contacts_crmecoup?.name?.toLowerCase() || '';
      const phone = c.contacts_crmecoup?.phone?.toLowerCase() || '';
      return name.includes(ql) || phone.includes(ql);
    });
  }, [conversations, q, serverResults]);

  const handleConfirm = async () => {
    if (!message || !selected) return;
    const target = filtered.find((c) => c.id === selected) || conversations.find((c) => c.id === selected);
    if (!target) return;
    setSending(true);
    try {
      await onForward(target, message);
      onOpenChange(false);
    } finally {
      setSending(false);
    }
  };

  const mediaLabel = (m: Message) => {
    const t = (m.media_type || '').toLowerCase();
    if (t.includes('image') || t === 'sticker') return '📷 Foto';
    if (t.includes('video')) return '🎥 Video';
    if (t.includes('audio') || t === 'ptt' || t === 'voice') return '🎵 Audio';
    if (t.includes('document') || t === 'file') return '📄 Documento';
    return null;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Forward className="h-5 w-5" />
            Encaminhar mensagem
          </DialogTitle>
          <DialogDescription>
            Escolha uma conversa para encaminhar esta mensagem.
          </DialogDescription>
        </DialogHeader>

        {message && (
          <div className="mb-2 rounded border-l-4 border-primary bg-accent/40 p-2">
            <p className="text-xs text-muted-foreground">Voce vai encaminhar:</p>
            <p className="truncate text-sm">
              {mediaLabel(message) || message.body || '(vazio)'}
            </p>
          </div>
        )}

        <Input
          placeholder="Buscar por nome ou telefone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="mb-2"
          autoFocus
        />

        <div className="max-h-80 overflow-y-auto rounded border border-border">
          {filtered.length === 0 ? (
            <p className="p-4 text-center text-sm text-muted-foreground font-mono">
              // nenhuma conversa encontrada
            </p>
          ) : (
            filtered.map((c) => {
              const name =
                c.contacts_crmecoup?.name || c.contacts_crmecoup?.phone || 'Contato';
              const isSelected = selected === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelected(c.id)}
                  className={`flex w-full items-center gap-3 border-b border-border p-3 text-left transition-colors last:border-b-0 ${
                    isSelected ? 'bg-primary/10' : 'hover:bg-accent'
                  }`}
                  aria-pressed={isSelected}
                >
                  <ContactAvatar
                    contactId={c.contacts_crmecoup?.id}
                    contactName={c.contacts_crmecoup?.name}
                    contactPhone={c.contacts_crmecoup?.phone}
                    cachedAvatarUrl={c.contacts_crmecoup?.avatar_url}
                    cachedPreviewUrl={c.contacts_crmecoup?.avatar_preview_url}
                    avatarCachedAt={c.contacts_crmecoup?.avatar_cached_at}
                    channelId={c.channel_id ?? undefined}
                    channelProvider={c.channels_crmecoup?.provider}
                    size="sm"
                  />
                  <div className="flex-1 overflow-hidden">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {c.contacts_crmecoup?.phone}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={sending}
          >
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={!selected || sending}>
            {sending ? 'Enviando...' : 'Encaminhar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
