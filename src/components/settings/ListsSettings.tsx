import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { List, Plus, Pencil, Trash2, AlertCircle, RefreshCw } from 'lucide-react';
import { useLists, type List as ListType } from '@/hooks/useLists';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export function ListsSettings() {
  const { lists, loading, error, fetchLists, createList, updateList, deleteList } = useLists();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ListType | null>(null);
  const [deleting, setDeleting] = useState<ListType | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormDescription('');
    setDialogOpen(true);
  };

  const openEdit = (l: ListType) => {
    setEditing(l);
    setFormName(l.name);
    setFormDescription(l.description ?? '');
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      const payload = { name: formName.trim(), description: formDescription.trim() || null };
      if (editing) {
        await updateList(editing.id, payload);
      } else {
        await createList(payload);
      }
      setDialogOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsSubmitting(true);
    try {
      await deleteList(deleting.id);
      setDeleteDialogOpen(false);
      setDeleting(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card><CardContent className="p-6 space-y-3">
        <Skeleton className="h-6 w-32" />
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
      </CardContent></Card>
    );
  }

  if (error) {
    return (
      <Card><CardContent className="p-6">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h3 className="text-lg font-semibold">Erro ao carregar listas</h3>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={fetchLists} variant="outline" className="gap-2"><RefreshCw className="h-4 w-4" /> Tentar novamente</Button>
        </div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2"><List className="h-6 w-6" /> Listas</h2>
          <p className="text-muted-foreground">Gerencie listas para segmentar contatos e campanhas.</p>
        </div>
        <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Nova Lista</Button>
      </div>

      {lists.length === 0 ? (
        <Card><CardContent className="p-6">
          <div className="text-center space-y-4">
            <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
              <List className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold">Nenhuma lista cadastrada</h3>
            <p className="text-muted-foreground">Crie listas para organizar contatos em grupos.</p>
            <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Criar primeira lista</Button>
          </div>
        </CardContent></Card>
      ) : (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden md:table-cell">Descricao</TableHead>
                <TableHead className="hidden sm:table-cell">Criada em</TableHead>
                <TableHead className="w-24 text-right">Acoes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lists.map(l => (
                <TableRow key={l.id} className="group">
                  <TableCell className="font-medium">{l.name}</TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground text-sm">{l.description || '-'}</TableCell>
                  <TableCell className="hidden sm:table-cell text-muted-foreground text-sm">
                    {format(new Date(l.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(l)} aria-label={`Editar ${l.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => { setDeleting(l); setDeleteDialogOpen(true); }} aria-label={`Remover ${l.name}`}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar Lista' : 'Nova Lista'}</DialogTitle>
              <DialogDescription>{editing ? 'Atualize as informações da lista.' : 'Crie uma nova lista.'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="list-name">Nome</Label>
                <Input id="list-name" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ex: Leads Quentes" disabled={isSubmitting} autoFocus required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="list-desc">Descricao (opcional)</Label>
                <Textarea id="list-desc" value={formDescription} onChange={e => setFormDescription(e.target.value)} placeholder="Descricao da lista" disabled={isSubmitting} rows={3} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={isSubmitting}>Cancelar</Button>
              <Button type="submit" disabled={isSubmitting || !formName.trim()}>
                {isSubmitting ? 'Salvando...' : editing ? 'Salvar' : 'Criar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover lista</AlertDialogTitle>
            <AlertDialogDescription>Tem certeza que deseja remover &quot;{deleting?.name}&quot;?</AlertDialogDescription>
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
