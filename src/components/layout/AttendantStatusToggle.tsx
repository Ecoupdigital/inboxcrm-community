import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { useAttendantStatus } from '@/hooks/useAttendantStatus';
import { UnavailableConfirmDialog } from '@/components/inbox/UnavailableConfirmDialog';
import { cn } from '@/lib/utils';

export function AttendantStatusToggle() {
  const { status, setAvailability, isLoading } = useAttendantStatus();
  const [dialogOpen, setDialogOpen] = useState(false);

  // Retorna null se o usuario nao for atendente (is_attendant=false)
  if (!status) return null;

  const X = status.current_load;
  const Y = status.max_concurrent_chats;

  const loadColor =
    X < Y ? 'text-green-600' : X === Y ? 'text-yellow-600' : 'text-red-600';

  const handleToggle = async (checked: boolean) => {
    if (checked) {
      // Voltando a ficar disponivel: sem confirmacao necessaria
      await setAvailability(true);
    } else {
      if (X > 0) {
        // Tem conversas ativas: abre modal de escolha
        setDialogOpen(true);
      } else {
        // Sem conversas: desliga direto
        await setAvailability(false);
      }
    }
  };

  return (
    <div className="px-2 py-1.5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm">Status</span>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'text-xs font-medium',
              status.is_available ? 'text-green-600' : 'text-muted-foreground'
            )}
          >
            {status.is_available ? 'Disponivel' : 'Indisponivel'}
          </span>
          <Switch
            checked={status.is_available}
            onCheckedChange={handleToggle}
            disabled={isLoading}
          />
        </div>
      </div>

      <div className={cn('text-xs', loadColor)}>
        {X}/{Y} conversas ativas
      </div>

      {X >= Y && (
        <div className="text-xs text-red-600 bg-red-50 rounded px-2 py-1">
          Voce atingiu o limite. Novas conversas vao pra outros atendentes.
        </div>
      )}

      <UnavailableConfirmDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        currentLoad={X}
        onConfirm={async () => {
          await setAvailability(false);
        }}
        onCancel={() => {}}
      />
    </div>
  );
}
