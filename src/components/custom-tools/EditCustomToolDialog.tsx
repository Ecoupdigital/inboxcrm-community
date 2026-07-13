/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Trash2,
  Plus,
  Save,
  Loader2,
  FileText,
  Variable,
  Workflow,
  Braces,
} from 'lucide-react';
import { useUpdateTool, type CustomTool, type InputParameter } from '@/hooks/useCustomTools';
import { toast } from 'sonner';
import { StepsListView } from './StepsListView';
import { OutputSchemaEditor } from './OutputSchemaEditor';
import { OutputMappingBuilder } from './OutputMappingBuilder';
import { DEFAULT_OUTPUT_SCHEMA } from '@/lib/customTools/outputSchema';

interface EditCustomToolDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tool: CustomTool | null;
}

export function EditCustomToolDialog({ open, onOpenChange, tool }: EditCustomToolDialogProps) {
  const updateMutation = useUpdateTool();
  const isSubmitting = updateMutation.isPending;
  const [activeTab, setActiveTab] = useState<'basico' | 'inputs' | 'steps' | 'output'>('basico');

  const [formData, setFormData] = useState({
    display_name: '',
    description: '',
    category: 'custom' as 'custom' | 'integration' | 'data' | 'utility',
    icon: 'Wrench',
    color: '#6366f1',
    steps: [] as any[],
    connections: [] as any[],
    output_schema: DEFAULT_OUTPUT_SCHEMA as Record<string, any> | null,
    output_template: null as Record<string, any> | string | null,
  });

  const [inputParameters, setInputParameters] = useState<InputParameter[]>([]);
  const [newParam, setNewParam] = useState<InputParameter>({
    name: '',
    type: 'string',
    required: false,
    description: '',
  });

  // Dirty form guard — snapshot do form inicial pra detectar mudanças não salvas (UX-003)
  const initialSnapshotRef = useRef<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  useEffect(() => {
    if (tool) {
      const next = {
        display_name: tool.display_name,
        description: tool.description || '',
        category: tool.category,
        icon: tool.icon,
        color: tool.color,
        steps: tool.steps || [],
        connections: tool.connections || [],
        output_schema: tool.output_schema ?? DEFAULT_OUTPUT_SCHEMA,
        output_template: tool.output_template ?? null,
      };
      setFormData(next);

      // Extrair parâmetros do input_schema
      const params: InputParameter[] = [];
      if (tool.input_schema?.properties) {
        Object.entries(tool.input_schema.properties).forEach(([name, schema]: [string, any]) => {
          params.push({
            name,
            type: schema.type || 'string',
            required: tool.input_schema.required?.includes(name) || false,
            description: schema.description || '',
            default: schema.default,
            validation: {
              pattern: schema.pattern,
              min: schema.minimum,
              max: schema.maximum,
              enum: schema.enum,
            },
          });
        });
      }
      setInputParameters(params);

      // Snapshot baseline assim que o tool carrega no dialog aberto
      if (open) {
        initialSnapshotRef.current = JSON.stringify({ form: next, params });
      }
    }
  }, [tool, open]);

  // Limpa snapshot quando o dialog fecha
  useEffect(() => {
    if (!open) {
      initialSnapshotRef.current = null;
      setConfirmDiscardOpen(false);
    }
  }, [open]);

  const isDirty = useMemo(() => {
    if (!initialSnapshotRef.current) return false;
    const current = JSON.stringify({ form: formData, params: inputParameters });
    return current !== initialSnapshotRef.current;
  }, [formData, inputParameters]);

  /**
   * Intercepta fechamento do dialog. Se o form tem mudanças não salvas,
   * abre AlertDialog de confirmação. Caso contrário fecha direto.
   * (UX-003 — cancelar dirty form não deve perder data silenciosamente.)
   */
  const handleClose = (next: boolean) => {
    if (!next && isDirty && !isSubmitting) {
      setConfirmDiscardOpen(true);
      return;
    }
    onOpenChange(next);
  };

  const handleAddParameter = () => {
    if (!newParam.name) {
      toast.error('Nome do parâmetro é obrigatório');
      return;
    }

    if (inputParameters.some(p => p.name === newParam.name)) {
      toast.error('Já existe um parâmetro com este nome');
      return;
    }

    setInputParameters([...inputParameters, newParam]);
    setNewParam({
      name: '',
      type: 'string',
      required: false,
      description: '',
    });
  };

  const handleRemoveParameter = (paramName: string) => {
    setInputParameters(inputParameters.filter(p => p.name !== paramName));
  };

  const buildInputSchema = () => {
    const properties: Record<string, any> = {};
    const required: string[] = [];

    inputParameters.forEach(param => {
      properties[param.name] = {
        type: param.type,
        description: param.description,
      };

      if (param.default !== undefined) {
        properties[param.name].default = param.default;
      }

      if (param.validation) {
        if (param.validation.pattern) properties[param.name].pattern = param.validation.pattern;
        if (param.validation.min !== undefined) properties[param.name].minimum = param.validation.min;
        if (param.validation.max !== undefined) properties[param.name].maximum = param.validation.max;
        if (param.validation.enum) properties[param.name].enum = param.validation.enum;
      }

      if (param.required) {
        required.push(param.name);
      }
    });

    return {
      type: 'object' as const,
      properties,
      required,
    };
  };

  const handleUpdate = () => {
    if (!tool) return;

    if (!formData.display_name) {
      toast.error('Nome de exibição é obrigatório');
      return;
    }

    const inputSchema = buildInputSchema();

    updateMutation.mutate(
      {
        toolId: tool.id,
        updates: {
          ...formData,
          input_schema: inputSchema,
          output_schema: formData.output_schema ?? undefined,
          output_template: formData.output_template ?? null,
        },
      },
      {
        onSuccess: () => {
          // Reset snapshot — isso garante que próximo isDirty volta a ser false
          // imediatamente apos save (sem precisar fechar/reabrir).
          initialSnapshotRef.current = JSON.stringify({
            form: formData,
            params: inputParameters,
          });
          onOpenChange(false);
        },
      },
    );
  };

  const typeIcons: Record<string, string> = {
    string: '""',
    number: '123',
    boolean: 'T/F',
    object: '{}',
    array: '[]',
  };

  if (!tool) return null;

  return (
    <>
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>editar {tool.display_name}</DialogTitle>
          <DialogDescription>
            nome interno: <code className="bg-muted px-2 py-1 rounded">{tool.name}</code>
          </DialogDescription>
        </DialogHeader>

        <Tabs
          defaultValue="basico"
          value={activeTab}
          onValueChange={(v: any) => setActiveTab(v)}
          className="w-full"
        >
          <TabsList
            className="w-full justify-start overflow-x-auto sm:grid sm:grid-cols-4"
            aria-label="secoes da configuracao da tool"
          >
            <TabsTrigger value="basico" className="shrink-0 gap-2">
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>basico</span>
            </TabsTrigger>
            <TabsTrigger value="inputs" className="shrink-0 gap-2">
              <Variable className="h-4 w-4" aria-hidden="true" />
              <span>inputs</span>
            </TabsTrigger>
            <TabsTrigger value="steps" className="shrink-0 gap-2">
              <Workflow className="h-4 w-4" aria-hidden="true" />
              <span>steps</span>
            </TabsTrigger>
            <TabsTrigger value="output" className="shrink-0 gap-2">
              <Braces className="h-4 w-4" aria-hidden="true" />
              <span>output</span>
            </TabsTrigger>
          </TabsList>

          {/* Tab: Básico */}
          <TabsContent value="basico" className="space-y-4">
            <div className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="display_name">nome de exibicao</Label>
                <Input
                  id="display_name"
                  value={formData.display_name}
                  onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="description">descricao</Label>
                <Textarea
                  id="description"
                  rows={3}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="category">categoria</Label>
                <Select
                  value={formData.category}
                  onValueChange={(value: any) => setFormData({ ...formData, category: value })}
                >
                  <SelectTrigger id="category" aria-label="categoria da tool">
                    <SelectValue placeholder="selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">Custom</SelectItem>
                    <SelectItem value="integration">Integration</SelectItem>
                    <SelectItem value="data">Data</SelectItem>
                    <SelectItem value="utility">Utility</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="icon">icone (lucide)</Label>
                  <Input
                    id="icon"
                    value={formData.icon}
                    onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                  />
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="color">cor</Label>
                  <div className="flex gap-2">
                    <Input
                      id="color"
                      type="color"
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      className="w-20"
                      aria-label="seletor visual de cor"
                    />
                    <Input
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      placeholder="#6366f1"
                      aria-label="cor hexadecimal (formato #RRGGBB)"
                      pattern="^#[0-9A-Fa-f]{6}$"
                    />
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Tab: Inputs */}
          <TabsContent value="inputs" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Adicionar Parâmetro de Entrada</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="grid gap-2">
                    <Label>Nome do Parâmetro</Label>
                    <Input
                      placeholder="contact_id"
                      value={newParam.name}
                      onChange={(e) => setNewParam({ ...newParam, name: e.target.value })}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label>tipo</Label>
                    <Select
                      value={newParam.type}
                      onValueChange={(value: any) => setNewParam({ ...newParam, type: value })}
                    >
                      <SelectTrigger aria-label="tipo do parametro">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="string">String</SelectItem>
                        <SelectItem value="number">Number</SelectItem>
                        <SelectItem value="boolean">Boolean</SelectItem>
                        <SelectItem value="object">Object</SelectItem>
                        <SelectItem value="array">Array</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Label>Descrição</Label>
                  <Input
                    placeholder="ID do contato (UUID)"
                    value={newParam.description}
                    onChange={(e) => setNewParam({ ...newParam, description: e.target.value })}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="required"
                    checked={newParam.required}
                    onChange={(e) => setNewParam({ ...newParam, required: e.target.checked })}
                    className="rounded"
                  />
                  <Label htmlFor="required" className="cursor-pointer">
                    Parâmetro obrigatório
                  </Label>
                </div>

                <Button onClick={handleAddParameter} className="w-full gap-2">
                  <Plus className="h-4 w-4" />
                  Adicionar Parâmetro
                </Button>
              </CardContent>
            </Card>

            <Separator />

            <div className="space-y-3">
              <h4 className="text-sm font-medium">
                Parâmetros Configurados ({inputParameters.length})
              </h4>

              {inputParameters.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  Nenhum parâmetro adicionado ainda
                </div>
              ) : (
                <div className="space-y-2">
                  {inputParameters.map((param) => (
                    <div
                      key={param.name}
                      className="flex items-center justify-between p-3 border rounded-lg"
                    >
                      <div className="flex items-center gap-3 flex-1">
                        <div className="w-10 h-10 rounded bg-muted flex items-center justify-center font-mono text-xs">
                          {typeIcons[param.type]}
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium font-mono text-sm">{param.name}</span>
                            <Badge variant="outline" className="text-xs">{param.type}</Badge>
                            {param.required && (
                              <Badge variant="destructive" className="text-xs">Required</Badge>
                            )}
                          </div>
                          {param.description && (
                            <p className="text-xs text-muted-foreground mt-1">
                              {param.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveParameter(param.name)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          {/* Tab: Steps */}
          <TabsContent value="steps" className="space-y-4">
            <StepsListView
              steps={formData.steps}
              connections={formData.connections}
              onStepsChange={(steps) => setFormData({ ...formData, steps })}
              onConnectionsChange={(connections) => setFormData({ ...formData, connections })}
            />
          </TabsContent>

          {/* Tab: Output */}
          <TabsContent value="output" className="space-y-4">
            <OutputSchemaEditor
              value={formData.output_schema ?? null}
              onChange={(schema) => setFormData({ ...formData, output_schema: schema })}
              currentTemplate={formData.output_template ?? null}
              onLoadExample={(ex) =>
                setFormData((prev) => ({
                  ...prev,
                  output_schema: ex.schema,
                  output_template: ex.template,
                }))
              }
            />

            <Separator />

            <OutputMappingBuilder
              steps={formData.steps ?? []}
              value={formData.output_template ?? null}
              onChange={(t) => setFormData({ ...formData, output_template: t })}
              schema={formData.output_schema ?? null}
            />
          </TabsContent>
        </Tabs>

        {/* Footer Actions */}
        <div className="sticky bottom-0 -mx-4 -mb-4 sm:-mx-6 sm:-mb-6 flex items-center justify-between gap-2 border-t bg-background px-4 py-3 sm:px-6 sm:py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleClose(false)}
            disabled={isSubmitting}
          >
            cancelar
          </Button>

          <Button
            type="button"
            onClick={handleUpdate}
            disabled={isSubmitting || !formData.display_name}
            className="gap-2"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            {isSubmitting ? 'salvando...' : 'salvar alteracoes'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Confirmação de descarte — UX-003 */}
    <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>descartar alteracoes?</AlertDialogTitle>
          <AlertDialogDescription>
            voce tem alteracoes nao salvas nesta tool. se sair agora, todas as
            mudancas serao perdidas.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>continuar editando</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setConfirmDiscardOpen(false);
              onOpenChange(false);
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            descartar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
