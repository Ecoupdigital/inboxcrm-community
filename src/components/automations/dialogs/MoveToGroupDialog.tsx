import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { GroupNameSelect } from '@/components/automations/GroupNameSelect';
import type { Automation } from '@/types/automation';

// Fase 107-05: dialog "Mover para grupo", acionado pelo menu do card da lista.

interface MoveToGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: Automation | null;
  existingGroups: string[];
  onMove: (groupName: string | null) => Promise<void>;
}

export function MoveToGroupDialog({
  open,
  onOpenChange,
  automation,
  existingGroups,
  onMove,
}: MoveToGroupDialogProps) {
  const [selected, setSelected] = useState<string | null>(automation?.group_name ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelected(automation?.group_name ?? null);
  }, [automation?.id, automation?.group_name]);

  const handleMove = async () => {
    setBusy(true);
    try {
      await onMove(selected);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>Mover para grupo</DialogTitle>
          <DialogDescription>
            {automation ? `Escolha o grupo de "${automation.name}".` : ''}
          </DialogDescription>
        </DialogHeader>

        <GroupNameSelect value={selected} onChange={setSelected} existingGroups={existingGroups} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={handleMove} disabled={busy}>
            {busy ? 'Movendo...' : 'Mover'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
