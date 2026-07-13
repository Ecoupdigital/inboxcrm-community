import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';

export function ResetOrganizationDialog() {
  const { currentOrganization } = useOrganizationContext();
  const { isOwner } = usePermissions();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2>(1);
  const [open, setOpen] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOwner || !currentOrganization) return null;

  const orgName = currentOrganization.name || '';
  const isConfirmed = confirmationText.trim().toLowerCase() === orgName.trim().toLowerCase();

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setStep(1);
      setConfirmationText('');
      setLoading(false);
    }
  };

  const handleFirstConfirm = () => {
    setStep(2);
  };

  const handleReset = async () => {
    if (!isConfirmed || loading) return;

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('reset-organization', {
        body: {
          org_id: currentOrganization.id,
          confirmation: confirmationText.trim(),
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      const deleted = data?.deleted || {};
      const summary = Object.entries(deleted)
        .filter(([, count]) => (count as number) > 0)
        .map(([key, count]) => `${key}: ${count}`)
        .join(', ');

      toast({
        title: 'Organizacao resetada',
        description: summary || 'Todos os dados foram removidos.',
      });

      handleOpenChange(false);
      navigate('/app');
    } catch (err) {
      console.error('Error resetting organization:', err);
      toast({
        title: 'Erro ao resetar organização',
        description: err instanceof Error ? err.message : 'Erro desconhecido',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2 className="h-4 w-4 mr-2" />
          Resetar organização
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        {step === 1 ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 tracking-tight">
                <AlertTriangle className="h-5 w-5 text-destructive" />
                Resetar organização
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-2">
                <span className="block">
                  Tem certeza? Isso vai apagar <strong>TODOS</strong> os dados da organização:
                </span>
                <span className="block text-destructive font-medium">
                  mensagens, conversas, contatos, deals, automações, campanhas, canais, histórico de IA e base de conhecimento.
                </span>
                <span className="block font-semibold">
                  Esta ação é irreversível.
                </span>
                <span className="block text-muted-foreground text-xs">
                  A estrutura da organização (pipelines, stages, membros) será mantida.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>cancelar</AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={handleFirstConfirm}
               
              >
                continuar
              </Button>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 tracking-tight">
                <AlertTriangle className="h-5 w-5 text-destructive" />
                Confirmar reset
              </AlertDialogTitle>
              <AlertDialogDescription>
                Digite o nome da organização para confirmar: <strong>{orgName}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="py-4">
              <Label htmlFor="confirmation" className="text-sm text-muted-foreground">
                Nome da organização
              </Label>
              <Input
                id="confirmation"
                value={confirmationText}
                onChange={(e) => setConfirmationText(e.target.value)}
                placeholder={orgName}
                className="mt-1"
                autoFocus
                disabled={loading}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={loading}>
                cancelar
              </AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={handleReset}
                disabled={!isConfirmed || loading}
               
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    resetando...
                  </>
                ) : (
                  'resetar tudo'
                )}
              </Button>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
