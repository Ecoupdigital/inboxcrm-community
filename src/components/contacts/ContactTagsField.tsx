/**
 * ContactTagsField (72-04)
 * Editor de tags RELACIONAL para o form de Contatos, atrás da flag contacts_unified_tags.
 *
 * Props:
 *   contactId: string | null — null em criação nova; string em edição.
 *   orgId: string — organização atual.
 *   value: string[] — tagIds selecionados (para modo criação, seleção local).
 *   onChange: (tagIds: string[]) => void — callback para modo criação.
 *
 * Comportamento:
 *   - Edição (contactId existe): persiste imediatamente via add/remove mutations.
 *   - Criação (contactId = null): mantém seleção local via value/onChange.
 *   - Cria tag nova inline (input + Enter → useCreateTag → seleciona).
 *   - UI: combobox/multiselect com badges removíveis coloridos.
 */

import { useState } from 'react';
import { X, Plus, Check, Tag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  useTagsQuery,
  useContactTags,
  useAddTagToContact,
  useRemoveTagFromContact,
  useCreateTag,
  Tag as TagType,
} from '@/hooks/useTags';

interface ContactTagsFieldProps {
  contactId?: string | null;
  orgId: string;
  value?: string[];
  onChange?: (tagIds: string[]) => void;
}

export function ContactTagsField({
  contactId,
  value = [],
  onChange,
}: ContactTagsFieldProps) {
  const [open, setOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const { data: allTags = [] } = useTagsQuery();
  const { data: contactTagsList = [] } = useContactTags(contactId);
  const addTagMutation = useAddTagToContact();
  const removeTagMutation = useRemoveTagFromContact();
  const createTagMutation = useCreateTag();

  // Se contactId existe → selecionados vindos do banco; senão → do value local
  const selectedTagIds: string[] = contactId
    ? contactTagsList.map((t: TagType) => t.id)
    : value;

  const selectedTags: TagType[] = contactId
    ? contactTagsList
    : allTags.filter((t: TagType) => value.includes(t.id));

  const filteredTags = allTags.filter((t: TagType) =>
    t.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  async function handleToggleTag(tag: TagType) {
    const isSelected = selectedTagIds.includes(tag.id);

    if (contactId) {
      // Edição: persistir imediatamente
      if (isSelected) {
        await removeTagMutation.mutateAsync({ contactId, tagId: tag.id });
      } else {
        await addTagMutation.mutateAsync({ contactId, tagId: tag.id });
      }
    } else {
      // Criação: seleção local
      if (!onChange) return;
      if (isSelected) {
        onChange(value.filter((id) => id !== tag.id));
      } else {
        onChange([...value, tag.id]);
      }
    }
  }

  function handleRemoveTag(tagId: string) {
    if (contactId) {
      removeTagMutation.mutate({ contactId, tagId });
    } else if (onChange) {
      onChange(value.filter((id) => id !== tagId));
    }
  }

  async function handleCreateTag() {
    const name = newTagName.trim();
    if (!name || isCreating) return;
    setIsCreating(true);
    try {
      const created = await createTagMutation.mutateAsync({
        name,
        color: '#6366f1', // default indigo
        description: null,
      });
      // Selecionar automaticamente após criar
      if (contactId) {
        await addTagMutation.mutateAsync({ contactId, tagId: created.id });
      } else if (onChange) {
        onChange([...value, created.id]);
      }
      setNewTagName('');
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label>Tags</Label>

      {/* Badges das tags selecionadas */}
      <div className="flex flex-wrap gap-1 min-h-[28px]">
        {selectedTags.length === 0 ? (
          <span className="text-xs text-muted-foreground">Nenhuma tag</span>
        ) : (
          selectedTags.map((tag: TagType) => (
            <Badge
              key={tag.id}
              variant="secondary"
              className="flex items-center gap-1 pr-1"
              style={{
                backgroundColor: tag.color ? `${tag.color}25` : undefined,
                borderColor: tag.color ? `${tag.color}60` : undefined,
                color: tag.color || undefined,
              }}
            >
              {tag.name}
              <button
                type="button"
                onClick={() => handleRemoveTag(tag.id)}
                className="ml-0.5 rounded-full hover:bg-destructive/20 p-0.5"
                aria-label={`Remover tag ${tag.name}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </Badge>
          ))
        )}
      </div>

      {/* Popover para selecionar tags existentes ou criar nova */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5">
            <Tag className="w-3.5 h-3.5" />
            Gerenciar tags
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-3 space-y-3" align="start">
          {/* Buscar tags existentes */}
          <Input
            placeholder="Buscar tag..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-8 text-sm"
          />

          {/* Lista de tags */}
          <div className="max-h-40 overflow-y-auto space-y-0.5">
            {filteredTags.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-2">
                Nenhuma tag encontrada
              </p>
            ) : (
              filteredTags.map((tag: TagType) => {
                const isSelected = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => handleToggleTag(tag)}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded hover:bg-accent text-left transition-colors"
                  >
                    <div
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: tag.color || '#94a3b8' }}
                    />
                    <span className="flex-1 truncate">{tag.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Criar nova tag */}
          <div className="border-t border-border/60 pt-2 space-y-1.5">
            <p className="text-xs text-muted-foreground">Criar nova tag</p>
            <div className="flex gap-1.5">
              <Input
                placeholder="Nome da tag"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateTag();
                  }
                }}
                className="h-7 text-xs flex-1"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={!newTagName.trim() || isCreating}
                onClick={handleCreateTag}
                aria-label="Criar tag"
              >
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
