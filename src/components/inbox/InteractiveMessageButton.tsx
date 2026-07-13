import { useState } from 'react';
import { LayoutList, Loader2, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

interface InteractiveMessageButtonProps {
  conversationId?: string;
  phone?: string;
  disabled?: boolean;
}

/**
 * Fase 76-07: monta e envia uma mensagem interativa (botões) na conversa via uazapi-send.
 * Envio é ação explícita do usuário (não automático).
 */
export function InteractiveMessageButton({ conversationId, phone, disabled }: InteractiveMessageButtonProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [choices, setChoices] = useState<string[]>(['', '']);
  const [sending, setSending] = useState(false);

  const setChoice = (i: number, v: string) => setChoices((c) => c.map((x, idx) => (idx === i ? v : x)));
  const addChoice = () => setChoices((c) => (c.length < 3 ? [...c, ''] : c));
  const removeChoice = (i: number) => setChoices((c) => c.filter((_, idx) => idx !== i));

  const handleSend = async () => {
    const opts = choices.map((c) => c.trim()).filter(Boolean);
    if (!text.trim() || opts.length < 1) {
      toast({ title: 'Preencha o texto e ao menos 1 botão', variant: 'destructive' });
      return;
    }
    if (!conversationId || !phone) {
      toast({ title: 'Conversa sem canal/telefone', variant: 'destructive' });
      return;
    }
    setSending(true);
    try {
      const { data: conv } = await supabase.from('conversations_crmecoup').select('channel_id').eq('id', conversationId).single();
      if (!conv?.channel_id) throw new Error('Canal não encontrado');
      const { data, error } = await supabase.functions.invoke('uazapi-send', {
        body: { channel_id: conv.channel_id, phone, interactive: { type: 'button', text, choices: opts } },
      });
      if (error || data?.error) throw new Error(error?.message || data?.error);
      toast({ title: 'Mensagem interativa enviada' });
      setText('');
      setChoices(['', '']);
      setOpen(false);
    } catch (e) {
      toast({ title: 'Erro ao enviar', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen(true)} aria-label="Mensagem interativa" title="Mensagem com botões">
        <LayoutList className="w-4 h-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mensagem com botões</DialogTitle>
            <DialogDescription>Envie uma mensagem com até 3 botões de resposta rápida.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Texto da mensagem" value={text} onChange={(e) => setText(e.target.value)} />
            {choices.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input placeholder={`Botão ${i + 1}`} value={c} onChange={(e) => setChoice(i, e.target.value)} />
                {choices.length > 1 && (
                  <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => removeChoice(i)} aria-label="Remover">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
            {choices.length < 3 && (
              <Button variant="ghost" size="sm" onClick={addChoice}><Plus className="h-4 w-4 mr-1" /> Adicionar botão</Button>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={handleSend} disabled={sending}>
              {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null} Enviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
