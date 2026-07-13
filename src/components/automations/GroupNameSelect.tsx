import { useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { normalizeGroupName } from '@/lib/automation/groupAutomations';

// Fase 107-05: seletor de grupo criável (Select criável, SEM drag-and-drop —
// decisão travada §2.5 do CONTEXT). Reusado no dialog "Mover para grupo" e
// no dialog de configurações (07-05b).

const NONE = '__none__';
const NEW = '__new__';

interface GroupNameSelectProps {
  value: string | null;
  onChange: (value: string | null) => void;
  existingGroups: string[]; // distinctGroupNames da lista
}

export function GroupNameSelect({ value, onChange, existingGroups }: GroupNameSelectProps) {
  const [mode, setMode] = useState<'select' | 'new'>('select');
  const [newName, setNewName] = useState('');

  const handleValueChange = (raw: string) => {
    if (raw === NONE) {
      setMode('select');
      onChange(null);
      return;
    }
    if (raw === NEW) {
      setMode('new');
      onChange(normalizeGroupName(newName));
      return;
    }
    setMode('select');
    onChange(raw);
  };

  const handleNewNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewName(e.target.value);
    onChange(normalizeGroupName(e.target.value));
  };

  return (
    <div className="space-y-2">
      <Select value={mode === 'new' ? NEW : value ?? NONE} onValueChange={handleValueChange}>
        <SelectTrigger aria-label="Grupo">
          <SelectValue placeholder="Grupo" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Sem grupo</SelectItem>
          {existingGroups.map((g) => (
            <SelectItem key={g} value={g}>
              {g}
            </SelectItem>
          ))}
          <SelectItem value={NEW}>Novo grupo...</SelectItem>
        </SelectContent>
      </Select>
      {mode === 'new' && (
        <Input
          placeholder="Nome do novo grupo"
          value={newName}
          onChange={handleNewNameChange}
          autoFocus
        />
      )}
    </div>
  );
}
