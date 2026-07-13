/**
 * Fase 26-06: /app/settings/tags
 * Pagina dedicada para gestao de tags (criar, editar, deletar)
 * com contagem de uso (contacts + deals).
 *
 * OBS: existe tambem a secao TagsSettings em /app/settings (tabs).
 * Esta pagina e a rota dedicada solicitada pelo plano 26-06.
 */
import { useMemo, useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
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
import {
  Tag as TagIcon,
  Plus,
  Pencil,
  Trash2,
  AlertCircle,
  Users,
  Handshake,
} from 'lucide-react';
import {
  useTagsQuery,
  useCreateTag,
  useUpdateTag,
  useDeleteTag,
  useTagsUsage,
  type Tag,
} from '@/hooks/useTags';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const PRESET_COLORS = [
  { name: 'Azul', value: 'blue', bg: 'bg-blue-500', ring: 'ring-blue-500' },
  { name: 'Verde', value: 'green', bg: 'bg-green-500', ring: 'ring-green-500' },
  { name: 'Vermelho', value: 'red', bg: 'bg-red-500', ring: 'ring-red-500' },
  { name: 'Amarelo', value: 'yellow', bg: 'bg-yellow-500', ring: 'ring-yellow-500' },
  { name: 'Roxo', value: 'purple', bg: 'bg-purple-500', ring: 'ring-purple-500' },
  { name: 'Rosa', value: 'pink', bg: 'bg-pink-500', ring: 'ring-pink-500' },
  { name: 'Laranja', value: 'orange', bg: 'bg-orange-500', ring: 'ring-orange-500' },
];

function colorClassesOf(value: string) {
  return PRESET_COLORS.find(c => c.value === value) ?? PRESET_COLORS[0];
}

export default function TagsPage() {
  const tagsQuery = useTagsQuery();
  const usageQuery = useTagsUsage();

  const createTag = useCreateTag();
  const updateTag = useUpdateTag();
  const deleteTag = useDeleteTag();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);

  const [formName, setFormName] = useState('');
  const [formColor, setFormColor] = useState('blue');
  const [formDescription, setFormDescription] = useState('');

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tags = tagsQuery.data ?? [];
  const usage = usageQuery.data ?? {};
  const loading = tagsQuery.isLoading;
  const error = tagsQuery.error as Error | null;

  const sorted = useMemo(() => [...tags].sort((a, b) => a.name.localeCompare(b.name)), [tags]);

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormColor('blue');
    setFormDescription('');
    setDialogOpen(true);
  };

  const openEdit = (tag: Tag) => {
    setEditing(tag);
    setFormName(tag.name);
    setFormColor(tag.color || 'blue');
    setFormDescription(tag.description ?? '');
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = formName.trim();
    if (!name) return;
    const payload = {
      name,
      color: formColor,
      description: formDescription.trim() || null,
    };
    if (editing) {
      await updateTag.mutateAsync({ id: editing.id, updates: payload });
    } else {
      await createTag.mutateAsync(payload);
    }
    setDialogOpen(false);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    await deleteTag.mutateAsync(deleting.id);
    setDeleteDialogOpen(false);
    setDeleting(null);
  };

  const breadcrumbs = [
    { title: 'Configuracoes', href: '/app/settings' },
    { title: 'Tags' },
  ];

  const isSubmitting = createTag.isPending || updateTag.isPending;

  return (
    <AppLayout title="Tags" breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-2">
              <TagIcon className="h-6 w-6" />
              Tags
            </h1>
            <p className="text-muted-foreground text-sm">
              Gerencie tags reutilizaveis para organizar contatos e deals.
            </p>
          </div>
          <Button onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" />
            Nova tag
          </Button>
        </div>

        {error && (
          <Card>
            <CardContent className="p-6">
              <div className="flex items-center gap-2 text-destructive">
                <AlertCircle className="h-5 w-5" />
                <span>Erro ao carregar tags: {error.message}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {loading ? (
          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-56" />
            </CardHeader>
            <CardContent className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </CardContent>
          </Card>
        ) : sorted.length === 0 ? (
          <Card>
            <CardContent className="p-10">
              <div className="text-center space-y-4">
                <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
                  <TagIcon className="h-6 w-6 text-muted-foreground" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold">Nenhuma tag cadastrada</h3>
                  <p className="text-sm text-muted-foreground">
                    Crie a primeira tag para comecar a organizar seus contatos e deals.
                  </p>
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
            <CardHeader>
              <CardTitle className="text-base">{sorted.length} tags</CardTitle>
              <CardDescription>Tags podem ser aplicadas em contatos e deals.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tag</TableHead>
                    <TableHead className="hidden md:table-cell">Descricao</TableHead>
                    <TableHead>Uso</TableHead>
                    <TableHead className="hidden sm:table-cell">Criada em</TableHead>
                    <TableHead className="w-24 text-right">Acoes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sorted.map(tag => {
                    const cc = colorClassesOf(tag.color);
                    const u = usage[tag.id] ?? { contacts: 0, deals: 0, total: 0 };
                    return (
                      <TableRow key={tag.id} className="group">
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className={`inline-block h-3 w-3 rounded-full ${cc.bg}`} />
                            <span className="font-medium">{tag.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell text-muted-foreground text-sm">
                          {tag.description || '-'}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground">
                            <Badge variant="secondary" className="gap-1">
                              <Users className="h-3 w-3" />
                              {u.contacts}
                            </Badge>
                            <Badge variant="secondary" className="gap-1">
                              <Handshake className="h-3 w-3" />
                              {u.deals}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="hidden sm:table-cell text-muted-foreground text-sm">
                          {format(new Date(tag.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => openEdit(tag)}
                              aria-label={`Editar tag ${tag.name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setDeleting(tag);
                                setDeleteDialogOpen(true);
                              }}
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
      </div>

      {/* Create / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar tag' : 'Nova tag'}</DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Atualize nome, cor e descricao.'
                  : 'Crie uma nova tag para organizar contatos e deals.'}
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
                      className={`h-8 w-8 rounded-full ${c.bg} transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 ${c.ring} ${
                        formColor === c.value ? 'ring-2 ring-offset-2 scale-110' : 'hover:scale-105'
                      }`}
                      aria-label={`Cor ${c.name}`}
                      disabled={isSubmitting}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="tag-description">Descricao (opcional)</Label>
                <Textarea
                  id="tag-description"
                  value={formDescription}
                  onChange={e => setFormDescription(e.target.value)}
                  placeholder="Breve descricao do uso desta tag"
                  disabled={isSubmitting}
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || !formName.trim()}>
                {isSubmitting ? 'Salvando...' : editing ? 'Salvar' : 'Criar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover tag</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover a tag
              {deleting ? ` "${deleting.name}"` : ''}?
              {deleting && usage[deleting.id] && usage[deleting.id].total > 0 ? (
                <>
                  <br />
                  <span className="text-destructive">
                    Esta tag está em uso por {usage[deleting.id].contacts} contato(s) e{' '}
                    {usage[deleting.id].deals} deal(s). As associações serão removidas.
                  </span>
                </>
              ) : null}
              <br />
              Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteTag.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteTag.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteTag.isPending ? 'Removendo...' : 'Remover'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
