/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { ArrowLeft, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { getIcon, getNodeByType, filterCatalogItemsByFlags } from '@/lib/automation/nodeTypes';
import { categoryColor } from '@/lib/automation/categoryColors';
import { resolveConfigFormKind } from '@/lib/automation/configFormRouting';
import { listSubtypeSwitchOptions, mergeConfigOnSubtypeChange } from '@/lib/automation/subtypeSwitch';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { ConfigPanelNavProvider, useConfigPanelNav } from './panel/ConfigPanelNav';
import type { AutomationNode, AutomationEdge, NodeCatalogItem } from '@/types/automation';
import type { PayloadVariable } from '@/lib/automation/flattenPayload';

// Importar formulários de configuração específicos
import { TriggerConfigForm } from './config/TriggerConfigForm';
import { ConditionConfigForm } from './config/ConditionConfigForm';
import { ActionConfigForm } from './config/ActionConfigForm';
import { ConversationConfigForm } from './config/ConversationConfigForm';
import { DelayConfigForm } from './config/DelayConfigForm';
import { AIConfigForm } from './config/AIConfigForm';
import { UtilityConfigForm } from './config/UtilityConfigForm';
import { AdvancedConfigForm } from './config/AdvancedConfigForm';

interface NodeConfigPanelProps {
  node: AutomationNode | null;
  onClose: () => void;
  onSave: (nodeId: string, config: any, label?: string) => Promise<void>;
  /** Subtypes dos gatilhos da automação — usado pelo picker de campos das condições */
  triggerSubtypes?: string[];
  /** Fase 84-02: variáveis do payload do trigger webhook — alimenta o VariablePicker */
  webhookVariables?: PayloadVariable[];
  /** Fase 100-02 (S2): canvas completo — alimenta computeUpstreamOutputs (BFS reverso) */
  nodes?: AutomationNode[];
  edges?: AutomationEdge[];
  /** Fase 104-03c: troca de sub-tipo dentro da mesma categoria, sem deletar o nó */
  onChangeSubtype?: (nodeId: string, newSubtype: string, newConfig: Record<string, any>, newLabel?: string) => Promise<void>;
}

type PanelBodyProps = Omit<NodeConfigPanelProps, 'node'> & { node: AutomationNode };

// Miolo do painel. Vive DENTRO do ConfigPanelNavProvider (o contexto precisa
// envolver o consumidor), então todo hook que depende de `node` — já garantido
// não-null pelo wrapper de baixo — mora aqui.
function PanelBody({
  node,
  onClose,
  onSave,
  triggerSubtypes,
  webhookVariables,
  nodes,
  edges,
  onChangeSubtype,
}: PanelBodyProps) {
  const nav = useConfigPanelNav();
  const [label, setLabel] = useState(node.label || '');
  const [pendingSubtype, setPendingSubtype] = useState<NodeCatalogItem | null>(null);
  const conversationOn = useFeatureFlag('conversation_node');

  useEffect(() => {
    setLabel(node.label || '');
  }, [node.id, node.label]);

  // Reset da pilha de navegação SÓ ao trocar de nó. `nav.reset` é estável
  // (useCallback sem deps no provider), mas `nav` (o objeto) muda a cada
  // push/pop — incluí-lo nas deps reabriria um loop (reset() dispara logo
  // depois de um push()). Deps restritas de propósito.
  useEffect(() => {
    nav.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id]);

  const catalogItem = getNodeByType(node.node_type, node.node_subtype);
  const Icon = catalogItem?.icon ? getIcon(catalogItem.icon) : null;
  const color = categoryColor(catalogItem?.category, { nodeType: node.node_type });
  const kind = resolveConfigFormKind(node.node_type, node.node_subtype);

  const handleSave = async (config: any) => {
    await onSave(node.id, config, label);
  };

  // Fase 104-03c: troca de sub-tipo. Opções = mesma categoria+type do catálogo,
  // com os itens atrás de feature flag filtrados (mesmo padrão de
  // AutomationSidebar/AddElementDialog) — exceto o subtype ATUAL do nó, que fica
  // sempre visível no Select mesmo com a flag OFF (nó já existente continua
  // configurável, decisão da 104-01b: só o executor impõe a flag em runtime).
  const rawSwitchOptions = listSubtypeSwitchOptions(node.node_type, node.node_subtype);
  const isFlagOn = (key: string) => key === 'conversation_node' && conversationOn;
  const filteredSwitchOptions = filterCatalogItemsByFlags(rawSwitchOptions, isFlagOn);
  const currentCatalogItem = rawSwitchOptions.find((o) => o.subtype === node.node_subtype);
  const switchOptions =
    currentCatalogItem && !filteredSwitchOptions.some((o) => o.subtype === node.node_subtype)
      ? [...filteredSwitchOptions, currentCatalogItem]
      : filteredSwitchOptions;

  const mergePreview = pendingSubtype
    ? mergeConfigOnSubtypeChange(node.config as any, pendingSubtype.defaultConfig || {})
    : null;

  const confirmSubtypeChange = async () => {
    if (!pendingSubtype || !mergePreview || !onChangeSubtype) return;
    const oldCatalogItem = getNodeByType(node.node_type, node.node_subtype);
    // Só troca o label automaticamente se o usuário NUNCA renomeou (label atual
    // ainda é o label de catálogo do subtype antigo) — preserva rename manual.
    const labelUnchanged = !label || label === oldCatalogItem?.label;
    await onChangeSubtype(
      node.id,
      pendingSubtype.subtype,
      mergePreview.config,
      labelUnchanged ? pendingSubtype.label : undefined
    );
    setPendingSubtype(null);
  };

  const rootTitle = label || `${node.node_type} • ${node.node_subtype}`;
  const breadcrumbTitles = [rootTitle, ...nav.stack.map((s) => s.title)];

  return (
    <div className="w-[600px] max-w-[85vw] shrink-0 border-l bg-background flex flex-col h-full">
      {/* Header */}
      <div className="p-4 border-b">
        <div className="flex items-start justify-between mb-3">
          {nav.current ? (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Button variant="ghost" size="icon" aria-label="voltar" onClick={nav.pop}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <p className="text-sm truncate">
                {breadcrumbTitles.slice(0, -1).map((title, i) => (
                  <span key={i} className="text-muted-foreground">
                    {title} /{' '}
                  </span>
                ))}
                <span className="font-semibold">{breadcrumbTitles[breadcrumbTitles.length - 1]}</span>
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-3 flex-1">
              {Icon && (
                <div className="p-2 rounded" style={{ backgroundColor: categoryColor(catalogItem?.category, { alpha: 0.12, nodeType: node.node_type }) }}>
                  <Icon className="w-5 h-5" style={{ color }} />
                </div>
              )}
              <div className="flex-1">
                <Input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="font-semibold text-lg border-none p-0 h-auto focus-visible:ring-0 focus-visible:ring-offset-0 bg-transparent"
                  placeholder="Nome do nó"
                />
                <p className="text-xs text-muted-foreground capitalize">
                  {node.node_type} • {node.node_subtype}
                </p>
              </div>
            </div>
          )}
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="fechar painel">
            <X className="h-4 w-4" />
          </Button>
        </div>
        {!nav.current && <p className="text-sm text-muted-foreground">Configure as opções deste nó</p>}
      </div>

      {/* Content */}
      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {/* Fase 104-03c: troca de sub-tipo — só na raiz, nunca pra trigger (o
              próprio listSubtypeSwitchOptions já devolve [] pra trigger). */}
          {!nav.current && onChangeSubtype && switchOptions.length > 1 && (
            <div className="space-y-1.5 pb-4 border-b">
              <label className="text-sm font-medium">Tipo do bloco</label>
              <Select
                value={node.node_subtype}
                onValueChange={(subtype) => {
                  if (subtype === node.node_subtype) return;
                  const target = switchOptions.find((o) => o.subtype === subtype);
                  if (target) setPendingSubtype(target);
                }}
              >
                <SelectTrigger data-testid="node-subtype-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {switchOptions.map((option) => {
                    const OptionIcon = getIcon(option.icon);
                    return (
                      <SelectItem key={option.subtype} value={option.subtype}>
                        <span className="flex items-center gap-2">
                          <OptionIcon className="h-4 w-4" style={{ color: option.color }} />
                          {option.label}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Remount determinístico ao trocar de nó ou de subtype: corrige estado
              stale do react-hook-form entre nós do mesmo tipo (antes não havia key
              nem form.reset) e recarrega o form com o config mergeado pós-troca. */}
          <div key={`${node.id}:${node.node_subtype}`}>
            {kind === 'ai' && <AIConfigForm node={node} onSave={handleSave} onClose={onClose} />}
            {kind === 'trigger' && <TriggerConfigForm node={node} onSave={handleSave} onClose={onClose} />}
            {kind === 'condition' && (
              <ConditionConfigForm
                node={node}
                onSave={handleSave}
                onClose={onClose}
                triggerSubtypes={triggerSubtypes}
                nodes={nodes}
                edges={edges}
                currentNodeId={node.id}
              />
            )}
            {kind === 'advanced' && <AdvancedConfigForm node={node} onSave={handleSave} onClose={onClose} />}
            {kind === 'conversation' && (
              <ConversationConfigForm
                node={node}
                onSave={handleSave}
                onClose={onClose}
                webhookVariables={webhookVariables}
                nodes={nodes}
                edges={edges}
                currentNodeId={node.id}
              />
            )}
            {kind === 'action' && (
              <ActionConfigForm
                node={node}
                onSave={handleSave}
                onClose={onClose}
                webhookVariables={webhookVariables}
                nodes={nodes}
                edges={edges}
                currentNodeId={node.id}
              />
            )}
            {kind === 'delay' && <DelayConfigForm node={node} onSave={handleSave} onClose={onClose} />}
            {kind === 'utility' && <UtilityConfigForm node={node} onSave={handleSave} onClose={onClose} />}
          </div>
        </div>
      </ScrollArea>

      {/* Confirmação de troca de sub-tipo */}
      <AlertDialog open={!!pendingSubtype} onOpenChange={(open) => !open && setPendingSubtype(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar tipo do bloco?</AlertDialogTitle>
            <AlertDialogDescription>
              O bloco vira "{pendingSubtype?.label}".
              {mergePreview && mergePreview.droppedKeys.length > 0 && (
                <>
                  {' '}
                  {mergePreview.droppedKeys.length} configuração(ões) incompatível(is) será(ão) descartada(s) (
                  {mergePreview.droppedKeys.slice(0, 5).join(', ')}
                  {mergePreview.droppedKeys.length > 5 ? '...' : ''}).
                </>
              )}{' '}
              Conexões de saída podem precisar de reconexão (a validação da automação acusa handles órfãos).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSubtype(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSubtypeChange}>Trocar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function NodeConfigPanel({
  node,
  onClose,
  onSave,
  triggerSubtypes,
  webhookVariables,
  nodes,
  edges,
  onChangeSubtype,
}: NodeConfigPanelProps) {
  if (!node) return null;

  return (
    <ConfigPanelNavProvider>
      <PanelBody
        node={node}
        onClose={onClose}
        onSave={onSave}
        triggerSubtypes={triggerSubtypes}
        webhookVariables={webhookVariables}
        nodes={nodes}
        edges={edges}
        onChangeSubtype={onChangeSubtype}
      />
    </ConfigPanelNavProvider>
  );
}
