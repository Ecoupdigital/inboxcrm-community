import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Pencil } from 'lucide-react';
import { Message } from '@/hooks/useMessages';

interface EditMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: Message | null;
  onSave: (message: Message, newText: string) => Promise<void>;
}

export function EditMessageDialog({
  open,
  onOpenChange,
  message,
  onSave,
}: EditMessageDialogProps) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && message) {
      setText(message.body || '');
    }
    if (!open) {
      setSaving(false);
    }
  }, [open, message]);

  const trimmed = text.trim();
  const isValid = trimmed.length > 0 && trimmed !== (message?.body || '').trim();

  const handleSave = async () => {
    if (!message || !isValid) return;
    setSaving(true);
    try {
      await onSave(message, trimmed);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5" />
            Editar mensagem
          </DialogTitle>
          <DialogDescription>
            Voce pode editar mensagens proprias ate 15 minutos apos o envio. A
            edicao aparecera para o destinatario.
          </DialogDescription>
        </DialogHeader>

        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Novo texto"
          autoFocus
          disabled={saving}
          aria-label="Novo texto da mensagem"
        />

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!isValid || saving}>
            {saving ? 'Salvando...' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
