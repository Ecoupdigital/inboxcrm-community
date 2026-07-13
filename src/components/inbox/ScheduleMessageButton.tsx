import { useState } from 'react';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { useScheduledMessages } from '@/hooks/useScheduledMessages';
import { useToast } from '@/hooks/use-toast';

interface ScheduleMessageButtonProps {
  conversationId?: string;
  contactId?: string;
  disabled?: boolean;
}

/**
 * Fase 76-05: botão para agendar uma mensagem na conversa. Cria um registro pending
 * (NÃO envia — o disparo é feito pela edge function gated por flag scheduled_send).
 */
export function ScheduleMessageButton({ conversationId, contactId, disabled }: ScheduleMessageButtonProps) {
  const { schedule } = useScheduledMessages(conversationId);
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [when, setWhen] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSchedule = async () => {
    if (!body.trim() || !when) {
      toast({ title: 'Preencha a mensagem e o horário', variant: 'destructive' });
      return;
    }
    const dt = new Date(when);
    if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
      toast({ title: 'Escolha um horário futuro', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const ok = await schedule({ conversation_id: conversationId, contact_id: contactId, body, scheduled_for: dt.toISOString() });
    setSaving(false);
    if (ok) {
      toast({ title: 'Mensagem agendada', description: dt.toLocaleString('pt-BR') });
      setBody('');
      setWhen('');
      setOpen(false);
    } else {
      toast({ title: 'Erro ao agendar', variant: 'destructive' });
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-label="Agendar mensagem"
        title="Agendar mensagem"
      >
        <Clock className="w-4 h-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Agendar mensagem</DialogTitle>
            <DialogDescription>A mensagem será enviada no horário escolhido (quando o envio agendado estiver ativo).</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea placeholder="Mensagem..." value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={handleSchedule} disabled={saving}>{saving ? 'Agendando...' : 'Agendar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
