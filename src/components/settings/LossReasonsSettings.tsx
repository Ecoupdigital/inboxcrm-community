import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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
import { FileX, Plus, Pencil, Trash2, AlertCircle, RefreshCw } from 'lucide-react';
import { useLossReasons, type LossReason } from '@/hooks/useLossReasons';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export function LossReasonsSettings() {
  const { lossReasons, loading, error, fetchLossReasons, createLossReason, updateLossReason, deleteLossReason } = useLossReasons();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LossReason | null>(null);
  const [deleting, setDeleting] = useState<LossReason | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formRequired, setFormRequired] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormRequired(false);
    setDialogOpen(true);
  };

  const openEdit = (r: LossReason) => {
    setEditing(r);
    setFormName(r.name);
    setFormRequired(r.is_required);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      const payload = { name: formName.trim(), is_required: formRequired };
      if (editing) {
        await updateLossReason(editing.id, payload);
      } else {
        await createLossReason(payload);
      }
      setDialogOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleRequired = async (r: LossReason) => {
    await updateLossReason(r.id, { is_required: !r.is_required });
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsSubmitting(true);
    try {
      await deleteLossReason(deleting.id);
      setDeleteDialogOpen(false);
      setDeleting(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Card><CardContent className="p-6 space-y-3">
        <Skeleton className="h-6 w-48" />
        {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
      </CardContent></Card>
    );
  }

  if (error) {
    return (
      <Card><CardContent className="p-6">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h3 className="text-lg font-semibold">Erro ao carregar motivos de perda</h3>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={fetchLossReasons} variant="outline" className="gap-2"><RefreshCw className="h-4 w-4" /> Tentar novamente</Button>
        </div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2"><FileX className="h-6 w-6" /> Motivos de Perda</h2>
          <p className="text-muted-foreground">Configure os motivos de perda disponiveis ao fechar um deal como perdido.</p>
        </div>
        <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Novo Motivo</Button>
      </div>

      {lossReasons.length === 0 ? (
        <Card><CardContent className="p-6">
          <div className="text-center space-y-4">
            <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
              <FileX className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold">Nenhum motivo de perda</h3>
            <p className="text-muted-foreground">Adicione motivos para quando deals forem marcados como perdidos.</p>
            <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Criar primeiro motivo</Button>
          </div>
        </CardContent></Card>
      ) : (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden sm:table-cell">Obrigatorio</TableHead>
                <TableHead className="hidden md:table-cell">Criado em</TableHead>
                <TableHead className="w-24 text-right">Acoes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lossReasons.map(r => (
                <TableRow key={r.id} className="group">
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Switch
                      checked={r.is_required}
                      onCheckedChange={() => handleToggleRequired(r)}
                      aria-label={`Marcar ${r.name} como obrigatorio`}
                    />
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground text-sm">
                    {format(new Date(r.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(r)} aria-label={`Editar ${r.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => { setDeleting(r); setDeleteDialogOpen(true); }} aria-label={`Remover ${r.name}`}>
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
              <DialogTitle>{editing ? 'Editar Motivo' : 'Novo Motivo de Perda'}</DialogTitle>
              <DialogDescription>{editing ? 'Atualize o motivo de perda.' : 'Crie um novo motivo de perda.'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="loss-name">Nome</Label>
                <Input id="loss-name" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ex: Preco alto" disabled={isSubmitting} autoFocus required />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="loss-required">Obrigatorio</Label>
                  <p className="text-xs text-muted-foreground">Exigir selecao deste motivo ao perder deal</p>
                </div>
                <Switch id="loss-required" checked={formRequired} onCheckedChange={setFormRequired} disabled={isSubmitting} />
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
            <AlertDialogTitle>Remover motivo de perda</AlertDialogTitle>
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
