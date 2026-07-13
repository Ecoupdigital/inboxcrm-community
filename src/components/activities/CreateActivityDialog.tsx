import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useMembers } from '@/hooks/useMembers';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { ContactCombobox } from '@/components/crm/ContactCombobox';
import { DealCombobox } from '@/components/crm/DealCombobox';
import { useCreateActivity, type ActivityRecordType } from '@/hooks/useActivities';

type OriginType = 'none' | 'contact' | 'deal';

interface CreateActivityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Origem fixa (contexto do lead/negociação). Ignorada quando selectableOrigin. */
  contactId?: string;
  /** Origem fixa (contexto do lead/negociação). Ignorada quando selectableOrigin. */
  dealId?: string;
  /** Quando true, mostra um seletor para (opcionalmente) vincular a um contato ou
   *  negociação. Usado na aba Tarefas, onde a tarefa pode ser avulsa. No contexto
   *  do lead a origem vem fixa por props e o seletor fica escondido. */
  selectableOrigin?: boolean;
}

export function CreateActivityDialog({
  open,
  onOpenChange,
  contactId,
  dealId,
  selectableOrigin = false,
}: CreateActivityDialogProps) {
  const [type, setType] = useState<ActivityRecordType>('task');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [originType, setOriginType] = useState<OriginType>('none');
  const [originContactId, setOriginContactId] = useState('');
  const [originDealId, setOriginDealId] = useState('');
  const { members } = useMembers();
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id ?? '';

  const create = useCreateActivity();

  const reset = () => {
    setType('task');
    setTitle('');
    setDescription('');
    setDueAt('');
    setAssigneeId('');
    setOriginType('none');
    setOriginContactId('');
    setOriginDealId('');
  };

  // Trava o submit enquanto o usuário escolheu vincular mas não selecionou o alvo.
  const originIncomplete =
    selectableOrigin &&
    ((originType === 'contact' && !originContactId) ||
      (originType === 'deal' && !originDealId));

  const handleSubmit = async () => {
    if (!title.trim() || originIncomplete) return;

    // No contexto do lead a origem vem fixa por props; na aba Tarefas é escolhida
    // (e pode ficar avulsa). useCreateActivity herda o contato a partir do deal.
    const resolvedContactId = selectableOrigin
      ? originType === 'contact'
        ? originContactId || null
        : null
      : contactId ?? null;
    const resolvedDealId = selectableOrigin
      ? originType === 'deal'
        ? originDealId || null
        : null
      : dealId ?? null;

    await create.mutateAsync({
      type,
      title: title.trim(),
      description: description.trim() || null,
      due_at: dueAt ? new Date(dueAt).toISOString() : null,
      assignee_id: assigneeId.trim() || null,
      contact_id: resolvedContactId,
      deal_id: resolvedDealId,
    });
    reset();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent
        className="max-w-md"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>nova atividade</DialogTitle>
          <DialogDescription>
            registre uma ligação, reunião, nota ou tarefa
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="activity-type">tipo</Label>
            <Select value={type} onValueChange={(v) => setType(v as ActivityRecordType)}>
              <SelectTrigger id="activity-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="call">ligação</SelectItem>
                <SelectItem value="meeting">reunião</SelectItem>
                <SelectItem value="note">nota</SelectItem>
                <SelectItem value="task">tarefa</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="activity-title">título *</Label>
            <Input
              id="activity-title"
              placeholder="ex: ligar para discutir proposta"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="activity-description">descrição</Label>
            <Textarea
              id="activity-description"
              placeholder="detalhes opcionais"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          {selectableOrigin && (
            <div>
              <Label htmlFor="activity-origin">vincular a (opcional)</Label>
              <Select
                value={originType}
                onValueChange={(v) => {
                  setOriginType(v as OriginType);
                  setOriginContactId('');
                  setOriginDealId('');
                }}
              >
                <SelectTrigger id="activity-origin">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">nenhum (tarefa avulsa)</SelectItem>
                  <SelectItem value="contact">contato</SelectItem>
                  <SelectItem value="deal">negociação</SelectItem>
                </SelectContent>
              </Select>
              {originType === 'contact' && (
                <div className="mt-2">
                  <ContactCombobox
                    value={originContactId}
                    onChange={setOriginContactId}
                    orgId={orgId}
                  />
                </div>
              )}
              {originType === 'deal' && (
                <div className="mt-2">
                  <DealCombobox
                    value={originDealId}
                    onChange={setOriginDealId}
                    orgId={orgId}
                  />
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label htmlFor="activity-due">vencimento</Label>
              <Input
                id="activity-due"
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="activity-assignee">Responsável</Label>
              <Select
                value={assigneeId || 'none'}
                onValueChange={(v) => setAssigneeId(v === 'none' ? '' : v)}
              >
                <SelectTrigger id="activity-assignee">
                  <SelectValue placeholder="Ninguém" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Ninguém</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.user_id} value={m.user_id}>
                      {m.nome || m.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!title.trim() || originIncomplete || create.isPending}
          >
            {create.isPending ? 'salvando...' : 'criar atividade'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
