import { useState, useMemo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FormInput, Plus, Pencil, Trash2, GripVertical, AlertCircle, RefreshCw, Lock, Eye } from 'lucide-react';
import { useCustomFields, type CustomField, type FieldType, type EntityType } from '@/hooks/useCustomFields';

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Texto',
  number: 'Numero',
  date: 'Data',
  select: 'Selecao unica',
  multiselect: 'Selecao multipla',
  boolean: 'Sim/Nao',
  url: 'URL',
  email: 'Email',
  phone: 'Telefone',
};

function SortableFieldRow({
  field,
  onEdit,
  onDelete,
}: {
  field: CustomField;
  onEdit: (f: CustomField) => void;
  onDelete: (f: CustomField) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: field.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-3 p-3 border rounded-lg bg-background group hover:bg-muted/50 transition-colors"
    >
      <button
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing p-1 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring rounded"
        aria-label="Arrastar para reordenar"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm">{field.name}</span>
          <Badge variant="secondary" className="text-xs">{FIELD_TYPE_LABELS[field.field_type]}</Badge>
          {field.is_private && (
            <Badge variant="outline" className="text-xs gap-1">
              <Lock className="h-3 w-3" /> Privado
            </Badge>
          )}
          {field.is_always_visible && (
            <Badge variant="outline" className="text-xs gap-1">
              <Eye className="h-3 w-3" /> Sempre visivel
            </Badge>
          )}
        </div>
        {field.description && (
          <p className="text-xs text-muted-foreground truncate">{field.description}</p>
        )}
      </div>

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button variant="ghost" size="icon" onClick={() => onEdit(field)} aria-label={`Editar ${field.name}`}>
          <Pencil className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={() => onDelete(field)} aria-label={`Remover ${field.name}`}>
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </div>
    </div>
  );
}

export function CustomFieldsSettings() {
  const { customFields, loading, error, fetchCustomFields, createCustomField, updateCustomField, deleteCustomField, reorderFields } = useCustomFields();
  const [activeTab, setActiveTab] = useState<EntityType>('lead');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CustomField | null>(null);
  const [deleting, setDeleting] = useState<CustomField | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<FieldType>('text');
  const [formDescription, setFormDescription] = useState('');
  const [formPrivate, setFormPrivate] = useState(false);
  const [formAlwaysVisible, setFormAlwaysVisible] = useState(false);
  const [formOptions, setFormOptions] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const leadFields = useMemo(() => customFields.filter(f => f.entity_type === 'lead'), [customFields]);
  const dealFields = useMemo(() => customFields.filter(f => f.entity_type === 'deal'), [customFields]);
  const currentFields = activeTab === 'lead' ? leadFields : dealFields;

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormType('text');
    setFormDescription('');
    setFormPrivate(false);
    setFormAlwaysVisible(false);
    setFormOptions('');
    setDialogOpen(true);
  };

  const openEdit = (f: CustomField) => {
    setEditing(f);
    setFormName(f.name);
    setFormType(f.field_type);
    setFormDescription(f.description ?? '');
    setFormPrivate(f.is_private);
    setFormAlwaysVisible(f.is_always_visible);
    setFormOptions(Array.isArray(f.options) ? f.options.join('\n') : '');
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSubmitting(true);
    try {
      const hasOptions = formType === 'select' || formType === 'multiselect';
      const options = hasOptions
        ? formOptions.split('\n').map(o => o.trim()).filter(Boolean)
        : null;
      const payload = {
        name: formName.trim(),
        field_type: formType,
        entity_type: editing ? editing.entity_type : activeTab,
        description: formDescription.trim() || null,
        is_private: formPrivate,
        is_always_visible: formAlwaysVisible,
        group_name: null,
        position: editing ? editing.position : currentFields.length,
        options,
      };
      if (editing) {
        await updateCustomField(editing.id, payload);
      } else {
        await createCustomField(payload);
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
      await deleteCustomField(deleting.id);
      setDeleteDialogOpen(false);
      setDeleting(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fields = activeTab === 'lead' ? leadFields : dealFields;
    const oldIndex = fields.findIndex(f => f.id === active.id);
    const newIndex = fields.findIndex(f => f.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = [...fields];
    const [moved] = newOrder.splice(oldIndex, 1);
    newOrder.splice(newIndex, 0, moved);
    reorderFields(activeTab, newOrder.map(f => f.id));
  };

  if (loading) {
    return (
      <Card><CardContent className="p-6 space-y-3">
        <Skeleton className="h-6 w-48" />
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}
      </CardContent></Card>
    );
  }

  if (error) {
    return (
      <Card><CardContent className="p-6">
        <div className="text-center space-y-4">
          <AlertCircle className="h-12 w-12 mx-auto text-destructive" />
          <h3 className="text-lg font-semibold">Erro ao carregar campos</h3>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={fetchCustomFields} variant="outline" className="gap-2"><RefreshCw className="h-4 w-4" /> Tentar novamente</Button>
        </div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2"><FormInput className="h-6 w-6" /> Campos Personalizados</h2>
          <p className="text-muted-foreground">Crie campos customizados para leads e deals. Arraste para reordenar.</p>
        </div>
        <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Novo Campo</Button>
      </div>

      <Tabs value={activeTab} onValueChange={v => setActiveTab(v as EntityType)}>
        <TabsList>
          <TabsTrigger value="lead">Campos de Lead ({leadFields.length})</TabsTrigger>
          <TabsTrigger value="deal">Campos de Deal ({dealFields.length})</TabsTrigger>
        </TabsList>

        {(['lead', 'deal'] as EntityType[]).map(entityType => {
          const fields = entityType === 'lead' ? leadFields : dealFields;
          return (
            <TabsContent key={entityType} value={entityType}>
              {fields.length === 0 ? (
                <Card><CardContent className="p-6">
                  <div className="text-center space-y-4">
                    <div className="mx-auto w-12 h-12 bg-muted rounded-lg flex items-center justify-center">
                      <FormInput className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <h3 className="text-lg font-semibold">Nenhum campo de {entityType === 'lead' ? 'lead' : 'deal'}</h3>
                    <p className="text-muted-foreground">Crie campos personalizados para capturar informações adicionais.</p>
                    <Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" /> Criar campo</Button>
                  </div>
                </CardContent></Card>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={fields.map(f => f.id)} strategy={verticalListSortingStrategy}>
                    <div className="space-y-2">
                      {fields.map(field => (
                        <SortableFieldRow
                          key={field.id}
                          field={field}
                          onEdit={openEdit}
                          onDelete={f => { setDeleting(f); setDeleteDialogOpen(true); }}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </TabsContent>
          );
        })}
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? 'Editar Campo' : 'Novo Campo Personalizado'}</DialogTitle>
              <DialogDescription>
                {editing
                  ? 'Atualize as configurações do campo.'
                  : `Novo campo para ${activeTab === 'lead' ? 'leads' : 'deals'}.`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="cf-name">Nome</Label>
                <Input id="cf-name" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Ex: Empresa" disabled={isSubmitting} autoFocus required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cf-type">Tipo</Label>
                <Select value={formType} onValueChange={v => setFormType(v as FieldType)} disabled={isSubmitting}>
                  <SelectTrigger id="cf-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FIELD_TYPE_LABELS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {(formType === 'select' || formType === 'multiselect') && (
                <div className="space-y-2">
                  <Label htmlFor="cf-options">Opcoes (uma por linha)</Label>
                  <Textarea
                    id="cf-options"
                    value={formOptions}
                    onChange={e => setFormOptions(e.target.value)}
                    placeholder={"Opcao 1\nOpcao 2\nOpcao 3"}
                    disabled={isSubmitting}
                    rows={4}
                  />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="cf-desc">Descricao (opcional)</Label>
                <Input id="cf-desc" value={formDescription} onChange={e => setFormDescription(e.target.value)} placeholder="Descricao do campo" disabled={isSubmitting} />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="cf-private">Campo privado</Label>
                  <p className="text-xs text-muted-foreground">Visivel apenas para admins</p>
                </div>
                <Switch id="cf-private" checked={formPrivate} onCheckedChange={setFormPrivate} disabled={isSubmitting} />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="cf-visible">Sempre visivel</Label>
                  <p className="text-xs text-muted-foreground">Exibir na listagem principal</p>
                </div>
                <Switch id="cf-visible" checked={formAlwaysVisible} onCheckedChange={setFormAlwaysVisible} disabled={isSubmitting} />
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
            <AlertDialogTitle>Remover campo</AlertDialogTitle>
            <AlertDialogDescription>Tem certeza que deseja remover &quot;{deleting?.name}&quot;? Dados existentes neste campo serão perdidos.</AlertDialogDescription>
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
