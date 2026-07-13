/**
 * ContactsBulkBar (72-04)
 * Barra de ações em lote para contatos selecionados na tabela.
 *
 * Ações:
 *   - Excluir (N): AlertDialog → useUndoableAction (1 ação agregada, 1 toast)
 *   - Adicionar tag: Select de tag → useAddTagToContact para cada id
 *   - Remover tag: idem com useRemoveTagFromContact
 *   - Exportar selecionados: exportToCsv/exportToXlsx sobre as linhas selecionadas
 *   - Limpar seleção
 *
 * NOTA: "Add a campanha" adiado para onda de Campanhas (onda 4).
 * REGRA DE OURO: excluir/taggear/exportar NÃO disparam canal (zero mensagem real).
 */

import { useState } from 'react';
import { Trash2, Tag, Download, X, Plus, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { exportToCsv, exportToXlsx } from '@/lib/export';
import { useTagsQuery, useAddTagToContact, useRemoveTagFromContact, Tag as TagType } from '@/hooks/useTags';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { Contact } from '@/hooks/useContacts';
import { formatPhoneDisplay } from '@/lib/phone';

interface ContactsBulkBarProps {
  selectedIds: Set<string>;
  contacts: Contact[];
  /** tagsBatch: Record<contactId, Tag[]> para export com flag ON */
  tagsBatch?: Record<string, TagType[]>;
  onClearSelection: () => void;
  onDeleteMany: (ids: string[]) => void;
  onInvalidate?: () => void;
}

export function ContactsBulkBar({
  selectedIds,
  contacts,
  tagsBatch = {},
  onClearSelection,
  onDeleteMany,
  onInvalidate,
}: ContactsBulkBarProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [tagAction, setTagAction] = useState<'add' | 'remove' | null>(null);
  const [tagSearchTerm, setTagSearchTerm] = useState('');

  const { data: allTags = [] } = useTagsQuery();
  const addTagMutation = useAddTagToContact();
  const removeTagMutation = useRemoveTagFromContact();
  const unifiedTags = useFeatureFlag('contacts_unified_tags');

  const selectedContacts = contacts.filter((c) => selectedIds.has(c.id));
  const count = selectedIds.size;

  const filteredTags = allTags.filter((t: TagType) =>
    t.name.toLowerCase().includes(tagSearchTerm.toLowerCase())
  );

  async function handleBulkAddTag(tagId: string) {
    setTagAction(null);
    const ids = Array.from(selectedIds);
    await Promise.all(ids.map((contactId) => addTagMutation.mutateAsync({ contactId, tagId })));
    onInvalidate?.();
  }

  async function handleBulkRemoveTag(tagId: string) {
    setTagAction(null);
    const ids = Array.from(selectedIds);
    await Promise.all(ids.map((contactId) => removeTagMutation.mutateAsync({ contactId, tagId })));
    onInvalidate?.();
  }

  function handleExport(format: 'csv' | 'xlsx') {
    const rows = selectedContacts.map((c) => {
      // Com flag ON, usar tags relacionais do batch; sem flag, usar legado
      const tagsStr = unifiedTags
        ? (tagsBatch[c.id] ?? []).map((t: TagType) => t.name).join(', ')
        : (c.attributes_json?.tags ?? []).join(', ');

      return {
        Nome: c.name || '',
        Email: c.email || '',
        Telefone: c.phone ? formatPhoneDisplay(c.phone) : '',
        Empresa: c.attributes_json?.company || '',
        Cargo: c.attributes_json?.position || '',
        Tags: tagsStr,
        Fonte: c.attributes_json?.source || '',
        'Data de Criação': new Date(c.created_at).toLocaleDateString('pt-BR'),
      };
    });

    const fileName = `contatos_selecionados_${new Date().toISOString().split('T')[0]}`;
    if (format === 'xlsx') {
      exportToXlsx(rows, fileName, 'Contatos');
    } else {
      exportToCsv(rows, fileName);
    }
  }

  return (
    <div className="border-t border-border/60 px-4 py-2 bg-muted/40 flex items-center justify-between text-sm flex-wrap gap-2">
      <div className="flex items-center gap-2">
        <Badge variant="secondary" className="font-mono tabular-nums">
          {count}
        </Badge>
        <span className="text-muted-foreground">
          {count === 1 ? 'contato selecionado' : 'contatos selecionados'}
        </span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {/* Adicionar tag */}
        <Popover
          open={tagAction === 'add'}
          onOpenChange={(o) => { setTagAction(o ? 'add' : null); setTagSearchTerm(''); }}
        >
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs">
              <Plus className="w-3.5 h-3.5" />
              <Tag className="w-3.5 h-3.5" />
              Tag
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-2 space-y-1.5" align="end">
            <p className="text-xs font-medium px-1">Adicionar tag</p>
            <Input
              placeholder="Buscar..."
              value={tagSearchTerm}
              onChange={(e) => setTagSearchTerm(e.target.value)}
              className="h-7 text-xs"
            />
            <div className="max-h-40 overflow-y-auto space-y-0.5">
              {filteredTags.map((tag: TagType) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleBulkAddTag(tag.id)}
                  className="w-full flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-accent text-left"
                >
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: tag.color || '#94a3b8' }} />
                  {tag.name}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {/* Remover tag */}
        <Popover
          open={tagAction === 'remove'}
          onOpenChange={(o) => { setTagAction(o ? 'remove' : null); setTagSearchTerm(''); }}
        >
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs">
              <Minus className="w-3.5 h-3.5" />
              <Tag className="w-3.5 h-3.5" />
              Tag
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-2 space-y-1.5" align="end">
            <p className="text-xs font-medium px-1">Remover tag</p>
            <Input
              placeholder="Buscar..."
              value={tagSearchTerm}
              onChange={(e) => setTagSearchTerm(e.target.value)}
              className="h-7 text-xs"
            />
            <div className="max-h-40 overflow-y-auto space-y-0.5">
              {filteredTags.map((tag: TagType) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleBulkRemoveTag(tag.id)}
                  className="w-full flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-accent text-left"
                >
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: tag.color || '#94a3b8' }} />
                  {tag.name}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {/* Exportar */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs">
              <Download className="w-3.5 h-3.5" />
              Exportar
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => handleExport('csv')}>CSV</DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleExport('xlsx')}>XLSX</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Excluir */}
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1 text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 className="w-3.5 h-3.5" />
          Excluir ({count})
        </Button>

        {/* Limpar */}
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClearSelection}>
          <X className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* AlertDialog de confirmação de exclusão */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {count} contato{count !== 1 ? 's' : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação pode ser desfeita nos próximos 10 segundos. Após confirmada, os contatos
              serão removidos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setDeleteOpen(false);
                onDeleteMany(Array.from(selectedIds));
                onClearSelection();
              }}
            >
              Excluir {count} contato{count !== 1 ? 's' : ''}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
