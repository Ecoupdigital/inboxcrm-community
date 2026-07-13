import { useState } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tag, Plus, Pencil, Trash2, AlertCircle, RefreshCw } from 'lucide-react';
import { useTags, type Tag as TagType } from '@/hooks/useTags';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const PRESET_COLORS = [
  { name: 'Rosa', value: 'pink', bg: 'bg-pink-500', ring: 'ring-pink-500' },
  { name: 'Verde', value: 'green', bg: 'bg-green-500', ring: 'ring-green-500' },
  { name: 'Vermelho', value: 'red', bg: 'bg-red-500', ring: 'ring-red-500' },
  { name: 'Azul', value: 'blue', bg: 'bg-blue-500', ring: 'ring-blue-500' },
  { name: 'Amarelo', value: 'yellow', bg: 'bg-yellow-500', ring: 'ring-yellow-500' },
  { name: 'Roxo', value: 'purple', bg: 'bg-purple-500', ring: 'ring-purple-500' },
  { name: 'Laranja', value: 'orange', bg: 'bg-orange-500', ring: 'ring-orange-500' },
];

function getColorClasses(color: string) {
  return PRESET_COLORS.find(c => c.value === color) ?? PRESET_COLORS[3];
}

export function TagsSettings() {
  const { tags, loading, error, fetchTags, createTag, updateTag, deleteTag } = useTags();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<TagType | null>(null);
  const [deletingTag, setDeletingTag] = useState<TagType | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formColor, setFormColor] = useState('blue');
  const [formDescription, setFormDescription] = useState('');

  const openCreate = () => {
    setEditingTag(null);
    setFormName('');
    setFormColor('blue');
    setFormDescription('');
    setDialogOpen(true);
  };

  const openEdit = (tag: TagType) => {
    setEditingTag(tag);
    setFormName(tag.name);
    setFormColor(tag.color);
    setFormDescription(tag.description ?? '');
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      if (editingTag) {
        await updateTag(editingTag.id, { name: formName.trim(), color: formColor, description: formDescription.trim() || null });
      } else {
        await createTag({ name: formName.trim(), color: formColor, description: formDescription.trim() || null });
      }
      setDialogOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingTag) return;
    setIsSubmitting(true);
    try {
      await deleteTag(deletingTag.id);
      setDeleteDialogOpen(false);
      setDeletingTag(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center space-y-4">
            <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
            <div>
              <h3 className="text-lg font-semibold">Erro ao carregar tags</h3>
              <p className="text-sm text-muted-foreground">{error}</p>
            </div>
            <Button onClick={fetchTags} variant="outline" className="gap-2">
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2">
            <Tag className="h-6 w-6" />
            Tags
          </h2>
          <p className="text-muted-foreground">Gerencie as tags usadas para organizar contatos e deals.</p>
        </div>
        <Button onClick={openCreate} className="gap-2">
          <Plus className="h-4 w-4" />
          Nova Tag
        </Button>
      </div>

      {tags.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <div className="text-center space-y-4">
              <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
                <Tag className="h-6 w-6 text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-lg font-semibold font-mono tracking-tight">// nenhuma tag cadastrada</h3>
                <p className="text-muted-foreground font-mono text-xs">&gt; crie sua primeira tag para organizar seus dados</p>
              </div>
              <Button onClick={openCreate} className="gap-2">
                <Plus className="h-4 w-4" />
                Criar primeira tag
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tag</TableHead>
                  <TableHead className="hidden md:table-cell">Descricao</TableHead>
                  <TableHead className="hidden sm:table-cell">Criada em</TableHead>
                  <TableHead className="w-24 text-right">Acoes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tags.map(tag => {
                  const colorCls = getColorClasses(tag.color);
                  return (
                    <TableRow key={tag.id} className="group">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className={`inline-block h-3 w-3 rounded-full ${colorCls.bg}`} />
                          <span className="font-medium">{tag.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-muted-foreground text-sm">
                        {tag.description || '-'}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-muted-foreground text-sm">
                        {format(new Date(tag.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button variant="ghost" size="icon" onClick={() => openEdit(tag)} aria-label={`Editar tag ${tag.name}`}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => { setDeletingTag(tag); setDeleteDialogOpen(true); }}
                            aria-label={`Remover tag ${tag.name}`}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editingTag ? 'Editar Tag' : 'Nova Tag'}</DialogTitle>
              <DialogDescription>
                {editingTag ? 'Atualize as informações da tag.' : 'Crie uma nova tag para organizar seus dados.'}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="tag-name">Nome</Label>
                <Input
                  id="tag-name"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                  placeholder="Ex: Cliente VIP"
                  disabled={isSubmitting}
                  autoFocus
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Cor</Label>
                <div className="flex flex-wrap gap-2">
                  {PRESET_COLORS.map(c => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setFormColor(c.value)}
                      className={`h-8 w-8 rounded-full ${c.bg} transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 ${c.ring} ${formColor === c.value ? 'ring-2 ring-offset-2 scale-110' : 'hover:scale-105'}`}
                      aria-label={`Cor ${c.name}`}
                      disabled={isSubmitting}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="tag-description">Descrição (opcional)</Label>
                <Textarea
                  id="tag-description"
                  value={formDescription}
                  onChange={e => setFormDescription(e.target.value)}
                  placeholder="Uma breve descrição para esta tag"
                  disabled={isSubmitting}
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !formName.trim()}>
                {isSubmitting ? 'Salvando...' : editingTag ? 'Salvar' : 'Criar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover tag</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover a tag &quot;{deletingTag?.name}&quot;? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={isSubmitting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {isSubmitting ? 'Removendo...' : 'Remover'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
