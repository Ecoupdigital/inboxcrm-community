/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useMemo } from 'react';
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
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Play, CheckCircle, XCircle, Loader2, Code, Sparkles, User, Radio, Settings2, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ContactSingleSelect, type SimpleContact } from '@/components/automations/config/ContactSingleSelect';
import { useChannels, type Channel } from '@/hooks/useChannels';
import { getNodeTestInputFields, type NodeTestInputField } from '@/lib/automation/nodeTestHelpers';
import type { AutomationNode, NodeTestResult } from '@/types/automation';

// Chaves de identidade do contato que o seletor rápido preenche automaticamente.
const CONTACT_FIELD_KEYS = ['contact.id', 'contact.name', 'contact.phone', 'contact.email'];

interface TestNodeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  node: AutomationNode | null;
  onTest: (nodeId: string, inputData: Record<string, any>) => Promise<NodeTestResult>;
}

export function TestNodeDialog({
  open,
  onOpenChange,
  node,
  onTest,
}: TestNodeDialogProps) {
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<NodeTestResult | null>(null);
  const [selectedContact, setSelectedContact] = useState<SimpleContact | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { channels } = useChannels();

  // Obter campos de entrada baseado no tipo de node
  const inputFields = useMemo(() => {
    if (!node) return [];
    return getNodeTestInputFields(node.node_type, node.node_subtype);
  }, [node]);

  // Particionar os campos: identidade de contato e canal ganham seletores reais
  // (preenchem os campos crus automaticamente); o resto continua como antes.
  const { contactFields, channelIdField, otherFields, hasQuickSelect } = useMemo(() => {
    const contact = inputFields.filter((f) => CONTACT_FIELD_KEYS.includes(f.key));
    const channel = inputFields.find((f) => f.key === 'channel.id') ?? null;
    const quickKeys = new Set([...contact.map((f) => f.key), ...(channel ? ['channel.id'] : [])]);
    return {
      contactFields: contact,
      channelIdField: channel,
      otherFields: inputFields.filter((f) => !quickKeys.has(f.key)),
      hasQuickSelect: contact.length > 0 || !!channel,
    };
  }, [inputFields]);

  // Inicializar valores padrão quando o diálogo abrir
  useMemo(() => {
    if (open && node && inputFields.length > 0) {
      const initialData: Record<string, any> = {};
      inputFields.forEach((field) => {
        if (field.defaultValue !== undefined) {
          initialData[field.key] = field.defaultValue;
        }
      });
      setFormData(initialData);
      setResult(null);
      setSelectedContact(null);
      setAdvancedOpen(false);
    }
  }, [open, node, inputFields]);

  const handleFieldChange = (key: string, value: any) => {
    setFormData((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  // Seleciona um contato real e propaga ID/nome/telefone/email para os campos crus
  // que o node usa (mantém input manual e seletor em sincronia via formData).
  const handleContactSelect = (contact: SimpleContact | null) => {
    setSelectedContact(contact);
    const keys = new Set(contactFields.map((f) => f.key));
    setFormData((prev) => {
      const next = { ...prev };
      if (keys.has('contact.id')) next['contact.id'] = contact?.id ?? '';
      if (keys.has('contact.name')) next['contact.name'] = contact?.name ?? '';
      if (keys.has('contact.phone')) next['contact.phone'] = contact?.phone ?? '';
      if (keys.has('contact.email')) next['contact.email'] = contact?.email ?? '';
      return next;
    });
  };

  const handleRunTest = async () => {
    if (!node) return;

    setIsRunning(true);
    setResult(null);

    try {
      // Construir contexto de execução a partir dos dados do formulário
      const inputContext = buildExecutionContext(formData);
      
      const testResult = await onTest(node.id, inputContext);
      setResult(testResult);
    } catch (error: any) {
      setResult({
        nodeId: node.id,
        nodeLabel: node.label || node.node_subtype,
        nodeType: node.node_type,
        nodeSubtype: node.node_subtype,
        status: 'error',
        input: formData,
        output: {},
        error: error.message || 'Erro desconhecido',
        duration: 0,
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleClose = () => {
    setFormData({});
    setResult(null);
    setSelectedContact(null);
    setAdvancedOpen(false);
    onOpenChange(false);
  };

  // Linha de campo cru reutilizada na lista normal e nas opções avançadas.
  const renderFieldRow = (field: NodeTestInputField) => (
    <div key={field.key} className="space-y-2">
      <Label htmlFor={field.key} className="flex items-center gap-2">
        {field.label}
        {field.required && <span className="text-destructive">*</span>}
      </Label>
      {field.description && (
        <p className="text-xs text-muted-foreground">{field.description}</p>
      )}
      {renderInputField(field, formData[field.key] || '', handleFieldChange)}
    </div>
  );

  if (!node) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Testar Node: {node.label || node.node_subtype}
          </DialogTitle>
          <DialogDescription>
            Insira os dados de entrada para testar este node isoladamente
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="flex-1 pr-4">
          <div className="space-y-6">
            {/* Informações do Node */}
            <div className="bg-muted/50 rounded-lg p-4">
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline">{node.node_type}</Badge>
                <Badge variant="secondary">{node.node_subtype}</Badge>
              </div>
              {node.label && (
                <p className="text-sm text-muted-foreground">{node.label}</p>
              )}
            </div>

            {/* Formulário de Entrada */}
            {inputFields.length > 0 && (
              <div className="space-y-4">
                <h3 className="font-semibold text-sm">Dados de Entrada</h3>

                {/* Seleção rápida: contato e canal reais preenchem os campos crus */}
                {hasQuickSelect && (
                  <div className="space-y-4 rounded-lg border p-4">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-muted-foreground" />
                      <h4 className="font-semibold text-sm">Seleção rápida</h4>
                    </div>

                    {contactFields.length > 0 && (
                      <div className="space-y-2">
                        <Label className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          Contato
                        </Label>
                        <ContactSingleSelect
                          value={selectedContact}
                          onChange={handleContactSelect}
                        />
                        <p className="text-xs text-muted-foreground">
                          Preenche ID, telefone e nome do contato automaticamente.
                        </p>
                      </div>
                    )}

                    {channelIdField && (
                      <div className="space-y-2">
                        <Label className="flex items-center gap-2">
                          <Radio className="h-4 w-4 text-muted-foreground" />
                          Canal
                        </Label>
                        {channels.length > 0 ? (
                          <div className="flex items-center gap-2">
                            <Select
                              value={formData['channel.id'] || ''}
                              onValueChange={(val) => handleFieldChange('channel.id', val)}
                            >
                              <SelectTrigger data-testid="test-node-channel-select" className="flex-1">
                                <SelectValue placeholder="Selecione um canal cadastrado" />
                              </SelectTrigger>
                              <SelectContent>
                                {channels.map((ch) => (
                                  <SelectItem key={ch.id} value={ch.id}>
                                    {channelLabel(ch)}
                                    {!ch.is_active ? ' · inativo' : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {formData['channel.id'] && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 shrink-0"
                                onClick={() => handleFieldChange('channel.id', '')}
                                aria-label="Limpar canal"
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            Nenhum canal cadastrado. Informe o ID manualmente nas opções avançadas.
                          </p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          Preenche o ID do canal automaticamente.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Demais campos (template, tipo de canal, etc.) seguem normais */}
                {otherFields.map(renderFieldRow)}

                {/* Edição manual dos campos de contato/canal vira opção avançada */}
                {hasQuickSelect && (
                  <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                    <CollapsibleTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="gap-2 px-2 text-muted-foreground"
                      >
                        <Settings2 className="h-4 w-4" />
                        Opções avançadas — preencher manualmente
                        <ChevronDown
                          className={cn(
                            'h-4 w-4 transition-transform',
                            advancedOpen && 'rotate-180'
                          )}
                        />
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="space-y-4 pt-4">
                      {contactFields.map(renderFieldRow)}
                      {channelIdField && renderFieldRow(channelIdField)}
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>
            )}

            {/* Resultado do Teste */}
            {result && (
              <>
                <Separator />
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-sm">Resultado do Teste</h3>
                    {result.status === 'success' ? (
                      <CheckCircle className="h-4 w-4 text-success" />
                    ) : (
                      <XCircle className="h-4 w-4 text-destructive" />
                    )}
                    <Badge
                      variant={result.status === 'success' ? 'default' : 'destructive'}
                    >
                      {result.status === 'success' ? 'Sucesso' : 'Erro'}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {result.duration}ms
                    </span>
                  </div>

                  {result.error && (
                    <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3">
                      <p className="text-sm text-destructive font-medium">Erro:</p>
                      <p className="text-sm text-destructive/80 mt-1">{result.error}</p>
                    </div>
                  )}

                  {/* Input Data */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Code className="h-4 w-4" />
                      <Label className="font-medium">Input Data</Label>
                    </div>
                    <div className="bg-muted rounded-lg p-3">
                      <pre className="text-xs overflow-auto max-h-48">
                        {formatJSON(result.input)}
                      </pre>
                    </div>
                  </div>

                  {/* Output Data */}
                  {result.status === 'success' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Code className="h-4 w-4" />
                        <Label className="font-medium">Output Data</Label>
                      </div>
                      <div className="bg-muted rounded-lg p-3">
                        <pre className="text-xs overflow-auto max-h-48">
                          {formatJSON(result.output)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Fechar
          </Button>
          <Button
            onClick={handleRunTest}
            disabled={isRunning || inputFields.length === 0}
          >
            {isRunning ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Executando...
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-2" />
                Executar Teste
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// BUG-FIX: formatJSON estava definido DENTRO do componente -> renderInputField (modulo) chamava
// fora de escopo (ReferenceError ao renderizar campo json). Hoisted para o modulo.
function formatJSON(obj: unknown): string {
  try { return JSON.stringify(obj, null, 2); } catch { return String(obj); }
}

// Rótulo legível do canal: instance_name (UazAPI) > provider > type. Mesma convenção
// da Channels page (ChannelCard).
function channelLabel(ch: Channel): string {
  const instance = (ch.config_json as Record<string, unknown> | null)?.instance_name as string | undefined;
  const main = instance || ch.provider || ch.type;
  return ch.type && main !== ch.type ? `${main} (${ch.type})` : main;
}

function renderInputField(
  field: NodeTestInputField,
  value: any,
  onChange: (key: string, value: any) => void
) {
  switch (field.type) {
    case 'textarea':
      return (
        <Textarea
          id={field.key}
          value={value || ''}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={field.placeholder}
          required={field.required}
          rows={3}
        />
      );

    case 'select':
      return (
        <Select
          value={value || ''}
          onValueChange={(val) => onChange(field.key, val)}
          required={field.required}
        >
          <SelectTrigger id={field.key}>
            <SelectValue placeholder={field.placeholder || 'Selecione...'} />
          </SelectTrigger>
          <SelectContent>
            {field.options?.map((option) => (
              <SelectItem key={option.value} value={String(option.value)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );

    case 'boolean':
      return (
        <Select
          value={value === true || value === 'true' ? 'true' : 'false'}
          onValueChange={(val) => onChange(field.key, val === 'true')}
          required={field.required}
        >
          <SelectTrigger id={field.key}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Sim</SelectItem>
            <SelectItem value="false">Não</SelectItem>
          </SelectContent>
        </Select>
      );

    case 'json':
      return (
        <Textarea
          id={field.key}
          value={typeof value === 'string' ? value : formatJSON(value)}
          onChange={(e) => {
            try {
              const parsed = JSON.parse(e.target.value);
              onChange(field.key, parsed);
            } catch {
              onChange(field.key, e.target.value);
            }
          }}
          placeholder={field.placeholder || '{}'}
          required={field.required}
          rows={4}
          className="font-mono text-xs"
        />
      );

    case 'number':
      return (
        <Input
          id={field.key}
          type="number"
          value={value || ''}
          onChange={(e) => onChange(field.key, parseFloat(e.target.value) || 0)}
          placeholder={field.placeholder}
          required={field.required}
        />
      );

    default:
      return (
        <Input
          id={field.key}
          type="text"
          value={value || ''}
          onChange={(e) => onChange(field.key, e.target.value)}
          placeholder={field.placeholder}
          required={field.required}
        />
      );
  }
}

/**
 * Constrói um ExecutionContext a partir dos dados do formulário
 */
function buildExecutionContext(formData: Record<string, any>): Record<string, any> {
  const context: Record<string, any> = {
    variables: {},
  };

  // Processar campos aninhados (ex: "contact.name", "message.body")
  Object.entries(formData).forEach(([key, value]) => {
    if (key.includes('.')) {
      const [parent, child] = key.split('.');
      if (!context[parent]) {
        context[parent] = {};
      }
      context[parent][child] = value;
    } else if (key.startsWith('variables.')) {
      const varKey = key.replace('variables.', '');
      context.variables[varKey] = value;
    } else {
      context[key] = value;
    }
  });

  // Processar campos JSON especiais
  if (formData['variables.custom']) {
    try {
      const customVars = typeof formData['variables.custom'] === 'string'
        ? JSON.parse(formData['variables.custom'])
        : formData['variables.custom'];
      context.variables = { ...context.variables, ...customVars };
    } catch {
      // Ignorar erro de parsing
    }
  }

  return context;
}

