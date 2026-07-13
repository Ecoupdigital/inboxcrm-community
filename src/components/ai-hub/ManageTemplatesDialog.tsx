import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Plus, Pencil, Trash2, Save, X, Sparkles } from 'lucide-react';
import { AGENT_TEMPLATES } from '@/hooks/useAIAgents';
import { toast } from 'sonner';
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

interface ManageTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface TemplateFormData {
  agent_name: string;
  display_name: string;
  description: string;
  agent_type: 'primary' | 'secondary';
  system_prompt: string;
  model: string;
  temperature: number;
  max_tokens: number;
  enabled_tools: string[];
  template_category: string;
  advanced_mode: boolean;
}

export function ManageTemplatesDialog({ open, onOpenChange }: ManageTemplatesDialogProps) {
  const [templates, setTemplates] = useState([...AGENT_TEMPLATES]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);

  const [formData, setFormData] = useState<TemplateFormData>({
    agent_name: '',
    display_name: '',
    description: '',
    agent_type: 'primary',
    system_prompt: '',
    model: 'gpt-4o-mini',
    temperature: 0.7,
    max_tokens: 1000,
    enabled_tools: [],
    template_category: 'general',
    advanced_mode: false,
  });

  const availableTools = [
    'create_deal',
    'update_deal',
    'search_contacts',
    'send_message',
    'schedule_task',
    'create_task',
    'search_knowledge_base',
    'update_contact',
    'create_contact',
  ];

  const handleStartEdit = (index: number) => {
    const template = templates[index];
    setFormData({
      agent_name: template.agent_name,
      display_name: template.display_name,
      description: template.description,
      agent_type: template.agent_type,
      system_prompt: template.system_prompt,
      model: template.model,
      temperature: template.temperature,
      max_tokens: template.max_tokens,
      enabled_tools: template.enabled_tools,
      template_category: template.template_category || 'general',
      advanced_mode: template.advanced_mode,
    });
    setEditingIndex(index);
    setIsCreatingNew(false);
  };

  const handleStartCreate = () => {
    setFormData({
      agent_name: '',
      display_name: '',
      description: '',
      agent_type: 'primary',
      system_prompt: '',
      model: 'gpt-4o-mini',
      temperature: 0.7,
      max_tokens: 1000,
      enabled_tools: [],
      template_category: 'general',
      advanced_mode: false,
    });
    setIsCreatingNew(true);
    setEditingIndex(null);
  };

  const handleSave = () => {
    if (!formData.agent_name || !formData.display_name) {
      toast.error('Preencha nome interno e nome de exibição');
      return;
    }

    const newTemplate = {
      ...formData,
      inherits_from: [],
    };

    if (isCreatingNew) {
      setTemplates([...templates, newTemplate] as typeof templates);
      toast.success('Template criado com sucesso!');
    } else if (editingIndex !== null) {
      const updated = [...templates];
      updated[editingIndex] = newTemplate as typeof templates[number];
      setTemplates(updated);
      toast.success('Template atualizado com sucesso!');
    }

    handleCancel();
  };

  const handleDelete = () => {
    if (deleteIndex !== null) {
      const updated = templates.filter((_, i) => i !== deleteIndex);
      setTemplates(updated);
      toast.success('Template excluído com sucesso!');
      setDeleteIndex(null);
    }
  };

  const handleCancel = () => {
    setEditingIndex(null);
    setIsCreatingNew(false);
  };

  const handleToggleTool = (tool: string) => {
    if (formData.enabled_tools.includes(tool)) {
      setFormData({
        ...formData,
        enabled_tools: formData.enabled_tools.filter((t) => t !== tool),
      });
    } else {
      setFormData({
        ...formData,
        enabled_tools: [...formData.enabled_tools, tool],
      });
    }
  };

  const handleExportTemplates = () => {
    const code = `export const AGENT_TEMPLATES = ${JSON.stringify(templates, null, 2)};`;
    navigator.clipboard.writeText(code);
    toast.success('Código copiado! Cole no arquivo useAIAgents.ts');
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-6xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" />
              Gerenciar Templates de Agents
            </DialogTitle>
            <DialogDescription>
              Crie, edite ou remova templates de agents pré-configurados
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Botões de ação */}
            <div className="flex items-center justify-between">
              <Button onClick={handleStartCreate} disabled={isCreatingNew || editingIndex !== null}>
                <Plus className="h-4 w-4 mr-2" />
                Novo Template
              </Button>
              <Button variant="outline" onClick={handleExportTemplates}>
                Exportar Código
              </Button>
            </div>

            <Separator />

            {/* Formulário de Edição/Criação */}
            {(isCreatingNew || editingIndex !== null) && (
              <Card className="border-primary">
                <CardHeader>
                  <CardTitle className="text-lg">
                    {isCreatingNew ? 'Criar Novo Template' : 'Editar Template'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Nome Interno (snake_case) *</Label>
                      <Input
                        placeholder="sales_agent_template"
                        value={formData.agent_name}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            agent_name: e.target.value.toLowerCase().replace(/\s+/g, '_'),
                          })
                        }
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Nome de Exibição *</Label>
                      <Input
                        placeholder="Agente de Vendas"
                        value={formData.display_name}
                        onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Descrição</Label>
                    <Input
                      placeholder="Especialista em vendas e prospecção"
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="space-y-2">
                      <Label>Tipo</Label>
                      <Select
                        value={formData.agent_type}
                        onValueChange={(value: 'primary' | 'secondary') =>
                          setFormData({ ...formData, agent_type: value })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="primary">Primary</SelectItem>
                          <SelectItem value="secondary">Secondary</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Model</Label>
                      <Select
                        value={formData.model}
                        onValueChange={(value) => setFormData({ ...formData, model: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="gpt-4o">GPT-4o</SelectItem>
                          <SelectItem value="gpt-4o-mini">GPT-4o Mini</SelectItem>
                          <SelectItem value="gpt-4-turbo">GPT-4 Turbo</SelectItem>
                          <SelectItem value="gpt-3.5-turbo">GPT-3.5 Turbo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Categoria</Label>
                      <Select
                        value={formData.template_category}
                        onValueChange={(value) => setFormData({ ...formData, template_category: value })}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sales">Vendas</SelectItem>
                          <SelectItem value="support">Suporte</SelectItem>
                          <SelectItem value="technical">Técnico</SelectItem>
                          <SelectItem value="marketing">Marketing</SelectItem>
                          <SelectItem value="general">Geral</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Temperature ({formData.temperature})</Label>
                      <input
                        type="range"
                        min="0"
                        max="2"
                        step="0.1"
                        value={formData.temperature}
                        onChange={(e) =>
                          setFormData({ ...formData, temperature: parseFloat(e.target.value) })
                        }
                        className="w-full"
                      />
                    </div>

                    <div className="space-y-2">
                      <Label>Max Tokens</Label>
                      <Input
                        type="number"
                        min="100"
                        max="4000"
                        value={formData.max_tokens}
                        onChange={(e) => setFormData({ ...formData, max_tokens: parseInt(e.target.value) })}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>System Prompt</Label>
                    <Textarea
                      placeholder="Você é um assistente..."
                      value={formData.system_prompt}
                      onChange={(e) => setFormData({ ...formData, system_prompt: e.target.value })}
                      rows={8}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Tools Habilitadas</Label>
                    <div className="flex flex-wrap gap-2">
                      {availableTools.map((tool) => (
                        <Badge
                          key={tool}
                          variant={formData.enabled_tools.includes(tool) ? 'default' : 'outline'}
                          className="cursor-pointer"
                          onClick={() => handleToggleTool(tool)}
                        >
                          {tool}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <Label>Advanced Mode</Label>
                      <p className="text-xs text-muted-foreground">
                        Resposta vai para variável ao invés de enviar automaticamente
                      </p>
                    </div>
                    <Switch
                      checked={formData.advanced_mode}
                      onCheckedChange={(checked) => setFormData({ ...formData, advanced_mode: checked })}
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={handleCancel}>
                      <X className="h-4 w-4 mr-2" />
                      Cancelar
                    </Button>
                    <Button onClick={handleSave}>
                      <Save className="h-4 w-4 mr-2" />
                      Salvar
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Lista de Templates */}
            <div className="grid gap-4 md:grid-cols-2">
              {templates.map((template, index) => (
                <Card key={index} className={editingIndex === index ? 'opacity-50' : ''}>
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <CardTitle className="text-base">{template.display_name}</CardTitle>
                        <CardDescription className="text-xs mt-1">
                          {template.description}
                        </CardDescription>
                      </div>
                      <Badge variant={template.agent_type === 'primary' ? 'default' : 'secondary'}>
                        {template.agent_type}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="text-xs space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Nome interno:</span>
                        <code className="text-xs bg-muted px-1 rounded">{template.agent_name}</code>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Model:</span>
                        <Badge variant="outline">{template.model}</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Categoria:</span>
                        <span>{template.template_category}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Tools:</span>
                        <span className="font-medium">{template.enabled_tools.length}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-muted-foreground">Temp:</span>
                        <span>{template.temperature}</span>
                      </div>
                    </div>

                    <Separator />

                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => handleStartEdit(index)}
                        disabled={isCreatingNew || editingIndex !== null}
                      >
                        <Pencil className="h-3 w-3 mr-1" />
                        Editar
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => setDeleteIndex(index)}
                        disabled={isCreatingNew || editingIndex !== null}
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        Excluir
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog de confirmação de exclusão */}
      <AlertDialog open={deleteIndex !== null} onOpenChange={() => setDeleteIndex(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir Template</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir o template "
              {deleteIndex !== null ? templates[deleteIndex].display_name : ''}"? Esta ação não pode ser
              desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
