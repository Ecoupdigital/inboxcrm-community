import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  currentLoad: number;
  onConfirm: () => Promise<void>; // efetiva is_available=false
  onCancel: () => void;
}

type Action = 'keep' | 'redistribute' | 'unassign';

export function UnavailableConfirmDialog({
  open,
  onOpenChange,
  currentLoad,
  onConfirm,
  onCancel,
}: Props) {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handle = async (action: Action) => {
    if (!user || !orgId) return;
    setBusy(true);
    try {
      // Busca conversas abertas atribuidas ao usuario
      const { data: convs, error } = await supabase
        .from('conversations_crmecoup')
        .select('id, channel_id, channels:channel_id ( type )')
        .eq('org_id', orgId)
        .eq('assignee_id', user.id)
        .eq('status', 'open');
      if (error) throw error;

      const convList = convs || [];

      if (action === 'redistribute') {
        // Para cada conversa, limpa assignee e chama assign_next_attendant
        for (const c of convList) {
          await supabase
            .from('conversations_crmecoup')
            .update({ assignee_id: null })
            .eq('id', c.id);

          const chType = (c.channels as { type?: string } | null)?.type ?? null;
          await supabase.rpc('assign_next_attendant', {
            p_org_id: orgId,
            p_conversation_id: c.id,
            p_channel: chType ?? undefined,
            p_reason: 'manual_redistribute',
          });
        }
        toast({ title: `${convList.length} conversas redistribuidas` });
      } else if (action === 'unassign') {
        // Volta pra fila: zera assignee em batch sem reatribuir
        const ids = convList.map((c) => c.id);
        if (ids.length) {
          await supabase
            .from('conversations_crmecoup')
            .update({ assignee_id: null })
            .in('id', ids);

          await supabase.from('assignment_log_crmecoup').insert(
            ids.map((cid) => ({
              org_id: orgId,
              conversation_id: cid,
              attendant_id: null as string | null,
              strategy_used: 'manual',
              reason: 'manual_redistribute',
            }))
          );
        }
        toast({ title: `${ids.length} conversas voltaram pra fila` });
      }
      // 'keep': mantem atribuidas, apenas efetiva indisponibilidade

      // Em todos os casos, efetiva is_available=false
      await onConfirm();
      onOpenChange(false);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Erro desconhecido';
      toast({ title: 'Erro', description: message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onCancel();
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Voce tem {currentLoad} {currentLoad === 1 ? 'conversa ativa' : 'conversas ativas'}. O que fazer?
          </DialogTitle>
          <DialogDescription>
            Voce vai ficar indisponivel. Suas conversas ativas precisam de uma decisao.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-2">
          <Button
            variant="outline"
            className="w-full justify-start"
            onClick={() => handle('keep')}
            disabled={busy}
          >
            <strong className="mr-2">Manter atribuidas:</strong>
            fico indisponivel mas mantenho as ativas
          </Button>
          <Button
            variant="outline"
            className="w-full justify-start"
            onClick={() => handle('redistribute')}
            disabled={busy}
          >
            <strong className="mr-2">Redistribuir:</strong>
            tentar atribuir cada uma a outro atendente
          </Button>
          <Button
            variant="outline"
            className="w-full justify-start"
            onClick={() => handle('unassign')}
            disabled={busy}
          >
            <strong className="mr-2">Voltar pra fila:</strong>
            sem atribuir, ficam aguardando
          </Button>
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              onCancel();
              onOpenChange(false);
            }}
            disabled={busy}
          >
            Cancelar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
