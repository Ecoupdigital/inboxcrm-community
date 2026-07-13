import { useState, useEffect, useRef } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { Loader2 } from 'lucide-react';

interface DeleteContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: { id: string; name?: string | null } | null;
  onConfirm: () => Promise<void>;
}

interface Counts {
  conversations: number;
  messages: number;
  deals: number;
}

export function DeleteContactDialog({
  open,
  onOpenChange,
  contact,
  onConfirm,
}: DeleteContactDialogProps) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const requiredName = (contact?.name || '').trim() || 'EXCLUIR';

  useEffect(() => {
    if (!open || !contact) {
      setCounts(null);
      setConfirmInput('');
      setSubmitting(false);
      return;
    }

    setLoadingCounts(true);
    setCounts(null);

    Promise.all([
      supabase
        .from('conversations_crmecoup')
        .select('id', { count: 'exact', head: true })
        .eq('contact_id', contact.id),
      supabase
        .from('deals_crmecoup')
        .select('id', { count: 'exact', head: true })
        .eq('contact_id', contact.id),
      supabase
        .from('messages_crmecoup')
        .select('id', { count: 'exact', head: true })
        .eq('contact_id', contact.id),
    ])
      .then(([convRes, dealsRes, msgsRes]) => {
        setCounts({
          conversations: convRes.count ?? 0,
          messages: msgsRes.count ?? 0,
          deals: dealsRes.count ?? 0,
        });
      })
      .catch(() => {
        setCounts({ conversations: 0, messages: 0, deals: 0 });
      })
      .finally(() => {
        setLoadingCounts(false);
        setTimeout(() => inputRef.current?.focus(), 100);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contact?.id]);

  const isConfirmed = confirmInput.trim() === requiredName;

  const handleConfirm = async () => {
    if (!isConfirmed || submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  if (!contact) return null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="tracking-tight">
            excluir contato "{contact.name || 'sem nome'}"
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3">
              {loadingCounts ? (
                <div className="flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verificando dados do contato...
                </div>
              ) : counts !== null ? (
                <p className="text-sm">
                  Serão apagados <strong>permanentemente</strong>:{' '}
                  <strong>{counts.conversations}</strong>{' '}
                  {counts.conversations === 1 ? 'conversa' : 'conversas'},{' '}
                  <strong>{counts.messages}</strong>{' '}
                  {counts.messages === 1 ? 'mensagem' : 'mensagens'},{' '}
                  <strong>{counts.deals}</strong>{' '}
                  {counts.deals === 1 ? 'deal' : 'deals'} e todo o histórico deste contato.
                </p>
              ) : null}
              <p className="text-destructive text-sm font-medium">
                Esta ação não pode ser desfeita.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2 py-2">
          <Label htmlFor="delete-contact-confirm" className="text-sm">
            Digite <strong>{requiredName}</strong> para confirmar:
          </Label>
          <Input
            id="delete-contact-confirm"
            ref={inputRef}
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder={requiredName}
            disabled={submitting}
            autoComplete="off"
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancelar</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={handleConfirm}
            disabled={!isConfirmed || submitting || loadingCounts}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Excluindo...
              </>
            ) : (
              'Excluir contato'
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
