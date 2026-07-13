import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAutomationTemplates } from '@/hooks/useAutomationTemplates';
import type { Automation, AutomationNode, AutomationEdge } from '@/types/automation';
import { exportAutomation } from '@/lib/automation/importExport';

interface CreateTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automation: Automation | null;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  onSuccess?: () => void;
}

const CATEGORIES = [
  { value: 'sales', label: 'Vendas' },
  { value: 'support', label: 'Suporte' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'operations', label: 'Operações' },
];

export function CreateTemplateDialog({
  open,
  onOpenChange,
  automation,
  nodes,
  edges,
  onSuccess,
}: CreateTemplateDialogProps) {
  const { createTemplate } = useAutomationTemplates();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('sales');
  const [isPublic, setIsPublic] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Preencher nome e descrição com dados da automação
  useEffect(() => {
    if (automation && open) {
      setName(automation.name || '');
      setDescription(automation.description || '');
    }
  }, [automation, open]);

  const handleCreate = async () => {
    if (!name.trim() || !automation) return;

    setIsSaving(true);
    try {
      // Exportar automação para formato de template
      const templateData = exportAutomation(automation, nodes, edges);

      const template = await createTemplate(
        name.trim(),
        description.trim() || undefined,
        category,
        templateData,
        isPublic
      );

      if (template) {
        // Reset form
        setName('');
        setDescription('');
        setCategory('sales');
        setIsPublic(true);
        onOpenChange(false);
        onSuccess?.();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Criar Template</DialogTitle>
          <DialogDescription>
            Salve esta automação como template para reutilizar no futuro
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Nome */}
          <div className="space-y-2">
            <Label htmlFor="template-name">Nome *</Label>
            <Input
              id="template-name"
              placeholder="Ex: Auto-resposta de Suporte"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>

          {/* Descrição */}
          <div className="space-y-2">
            <Label htmlFor="template-description">Descrição</Label>
            <Textarea
              id="template-description"
              placeholder="Descreva quando usar este template..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>

          {/* Categoria */}
          <div className="space-y-2">
            <Label htmlFor="template-category">Categoria *</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="template-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((cat) => (
                  <SelectItem key={cat.value} value={cat.value}>
                    {cat.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Público */}
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label htmlFor="template-public">Template Público</Label>
              <p className="text-xs text-muted-foreground">
                Outros usuários poderão ver e usar este template
              </p>
            </div>
            <Switch
              id="template-public"
              checked={isPublic}
              onCheckedChange={setIsPublic}
            />
          </div>

          {/* Info */}
          <div className="rounded-lg bg-muted p-3 text-sm">
            <p className="text-muted-foreground">
              Este template incluirá {nodes.length} nó(s) e {edges.length} conexão(ões)
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancelar
          </Button>
          <Button onClick={handleCreate} disabled={!name.trim() || isSaving}>
            {isSaving ? 'Salvando...' : 'Criar Template'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

