import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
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
import {
  CheckSquare, Plus, Pencil, Trash2, AlertCircle, RefreshCw,
  Phone, Mail, Calendar, MessageSquare, Video, FileText, Users, Star, Flag, Zap,
} from 'lucide-react';
import { useActivityTypes, type ActivityType } from '@/hooks/useActivityTypes';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const ICON_OPTIONS = [
  { value: 'CheckSquare', label: 'Tarefa', Icon: CheckSquare },
  { value: 'Phone', label: 'Telefone', Icon: Phone },
  { value: 'Mail', label: 'Email', Icon: Mail },
  { value: 'Calendar', label: 'Reuniao', Icon: Calendar },
  { value: 'MessageSquare', label: 'Mensagem', Icon: MessageSquare },
  { value: 'Video', label: 'Videochamada', Icon: Video },
  { value: 'FileText', label: 'Documento', Icon: FileText },
  { value: 'Users', label: 'Equipe', Icon: Users },
  { value: 'Star', label: 'Favorito', Icon: Star },
  { value: 'Flag', label: 'Marco', Icon: Flag },
  { value: 'Zap', label: 'Automacao', Icon: Zap },
];

const COLOR_OPTIONS = [
  { value: 'blue', bg: 'bg-blue-500', ring: 'ring-blue-500' },
  { value: 'green', bg: 'bg-green-500', ring: 'ring-green-500' },
  { value: 'red', bg: 'bg-red-500', ring: 'ring-red-500' },
  { value: 'yellow', bg: 'bg-yellow-500', ring: 'ring-yellow-500' },
  { value: 'purple', bg: 'bg-purple-500', ring: 'ring-purple-500' },
  { value: 'pink', bg: 'bg-pink-500', ring: 'ring-pink-500' },
  { value: 'orange', bg: 'bg-orange-500', ring: 'ring-orange-500' },
  { value: 'cyan', bg: 'bg-cyan-500', ring: 'ring-cyan-500' },
];

function getIconComponent(iconName: string) {
  const found = ICON_OPTIONS.find(o => o.value === iconName);
  return found?.Icon ?? CheckSquare;
}

function getColorBg(color: string) {
  return COLOR_OPTIONS.find(c => c.value === color)?.bg ?? 'bg-blue-500';
}

export function ActivityTypesSettings() {
  const { activityTypes, loading, error, fetchActivityTypes, createActivityType, updateActivityType, deleteActivityType } = useActivityTypes();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityType | null>(null);
  const [deleting, setDeleting] = useState<ActivityType | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState('CheckSquare');
  const [formColor, setFormColor] = useState('blue');

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormIcon('CheckSquare');
    setFormColor('blue');
    setDialogOpen(true);
  };

  const openEdit = (a: ActivityType) => {
    setEditing(a);
    setFormName(a.name);
    setFormIcon(a.icon);
    setFormColor(a.color);
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      const payload = { name: formName.trim(), icon: formIcon, color: formColor };
      if (editing) {
        await updateActivityType(editing.id, payload);
      } else {
        await createActivityType(payload);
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
      await deleteActivityType(deleting.id);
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
          <h3 className="text-lg font-semibold">Erro ao carregar tipos de atividade</h3>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={fetchActivityTypes} variant="outline" className="gap-2"><RefreshCw className="h-4 w-4" /> Tentar novamente</Button>
        </div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2"><CheckSquare className="h-6 w-6" /> Tipos de Atividade</h2>
          <p className="text-muted-foreground">Configure os tipos de atividade disponiveis no CRM.</p>
        </div>
        <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Novo Tipo</Button>
      </div>

      {activityTypes.length === 0 ? (
        <Card><CardContent className="p-6">
          <div className="text-center space-y-4">
            <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
              <CheckSquare className="h-6 w-6 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold">Nenhum tipo de atividade</h3>
            <p className="text-muted-foreground">Crie tipos de atividade como ligacao, email, reuniao, etc.</p>
            <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Criar tipo</Button>
          </div>
        </CardContent></Card>
      ) : (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tipo</TableHead>
                <TableHead className="hidden sm:table-cell">Criado em</TableHead>
                <TableHead className="w-24 text-right">Acoes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activityTypes.map(a => {
                const IconComp = getIconComponent(a.icon);
                const colorBg = getColorBg(a.color);
                return (
                  <TableRow key={a.id} className="group">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className={`h-8 w-8 rounded-lg ${colorBg} flex items-center justify-center`}>
                          <IconComp className="h-4 w-4 text-white" />
                        </div>
                        <span className="font-medium">{a.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-muted-foreground text-sm">
                      {format(new Date(a.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(a)} aria-label={`Editar ${a.name}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => { setDeleting(a); setDeleteDialogOpen(true); }} aria-label={`Remover ${a.name}`}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar Tipo de Atividade' : 'Novo Tipo de Atividade'}</DialogTitle>
              <DialogDescription>{editing ? 'Atualize o tipo de atividade.' : 'Crie um novo tipo de atividade.'}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="at-name">Nome</Label>
                <Input id="at-name" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ex: Ligacao" disabled={isSubmitting} autoFocus required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="at-icon">Icone</Label>
                <Select value={formIcon} onValueChange={setFormIcon} disabled={isSubmitting}>
                  <SelectTrigger id="at-icon">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>
                        <div className="flex items-center gap-2">
                          <opt.Icon className="h-4 w-4" />
                          <span>{opt.label}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Cor</Label>
                <div className="flex flex-wrap gap-2">
                  {COLOR_OPTIONS.map(c => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setFormColor(c.value)}
                      className={`h-8 w-8 rounded-full ${c.bg} transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 ${c.ring} ${formColor === c.value ? 'ring-2 ring-offset-2 scale-110' : 'hover:scale-105'}`}
                      aria-label={`Cor ${c.value}`}
                      disabled={isSubmitting}
                    />
                  ))}
                </div>
              </div>

              {/* Preview */}
              <div className="space-y-2">
                <Label>Preview</Label>
                <div className="flex items-center gap-3 p-3 border rounded-lg">
                  <div className={`h-8 w-8 rounded-lg ${getColorBg(formColor)} flex items-center justify-center`}>
                    {(() => { const I = getIconComponent(formIcon); return <I className="h-4 w-4 text-white" />; })()}
                  </div>
                  <span className="font-medium">{formName || 'Nome do tipo'}</span>
                </div>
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
            <AlertDialogTitle>Remover tipo de atividade</AlertDialogTitle>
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
