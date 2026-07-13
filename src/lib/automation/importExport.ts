/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import type { AutomationNode, AutomationEdge, Automation } from '@/types/automation';
import { regenerateNodeSecrets } from '@/lib/automation/regenerateNodeSecrets';

// Fase 74-05: campos de config que carregam pipeline/stage e precisam de remap
// ao importar entre orgs (senão viram refs órfãs).
const PIPELINE_FIELDS = ['pipeline_id'];
const STAGE_FIELDS = ['stage_id', 'to_stage', 'from_stage', 'target_stage_id', 'to_stage_id', 'from_stage_id'];

export interface UnmappedRef {
  nodeId: string;
  field: string;
  oldValue: string;
}

function remapConfigRefs(
  config: Record<string, unknown> | null | undefined,
  pipelineMap: Record<string, string>,
  stageMap: Record<string, string>,
  nodeId: string,
  unmapped: UnmappedRef[],
): Record<string, unknown> {
  const next = { ...(config || {}) };
  const apply = (fields: string[], map: Record<string, string>) => {
    for (const f of fields) {
      const val = next[f];
      if (val == null || val === '') continue;
      const key = String(val);
      if (map[key]) {
        next[f] = map[key];
      } else {
        unmapped.push({ nodeId, field: f, oldValue: key });
      }
    }
  };
  apply(PIPELINE_FIELDS, pipelineMap);
  apply(STAGE_FIELDS, stageMap);
  return next;
}

/**
 * Fase 74-05: descobre quais pipeline_ids/stage_ids uma automação exportada
 * referencia, para a UI montar o diálogo de mapeamento origem->destino.
 */
export function extractPipelineStageRefs(
  data: AutomationExportData,
): { pipelineIds: string[]; stageIds: string[] } {
  const pipelineIds = new Set<string>();
  const stageIds = new Set<string>();
  const scan = (config: Record<string, unknown> | null | undefined) => {
    if (!config) return;
    for (const f of PIPELINE_FIELDS) if (config[f]) pipelineIds.add(String(config[f]));
    for (const f of STAGE_FIELDS) if (config[f]) stageIds.add(String(config[f]));
  };
  for (const node of data.nodes || []) scan(node.config as unknown as Record<string, unknown>);
  scan(data.automation?.trigger_config as unknown as Record<string, unknown>);
  return { pipelineIds: [...pipelineIds], stageIds: [...stageIds] };
}

export interface AutomationExportData {
  automation: {
    name: string;
    description?: string;
    trigger_type: string;
    trigger_config?: Record<string, any>;
  };
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  exported_at: string;
  version: string;
}

const EXPORT_VERSION = '1.0.0';

/**
 * Exporta uma automação para JSON
 */
export function exportAutomation(
  automation: Automation,
  nodes: AutomationNode[],
  edges: AutomationEdge[]
): AutomationExportData {
  const exportedNodes = nodes.map(node => ({
    ...node,
    // IMPORTANTE: Preservar TODOS os campos do config, incluindo advanced_mode e auto_send_message
    config: node.config ? { ...node.config } : {},
    // Remover automation_id para permitir importar em outra automação
    automation_id: '' as any,
  }));

  return {
    automation: {
      name: automation.name,
      description: automation.description,
      trigger_type: automation.trigger_type,
      trigger_config: automation.trigger_config,
    },
    nodes: exportedNodes as unknown as AutomationNode[],
    edges: edges.map(edge => ({
      ...edge,
      // Remover automation_id para permitir importar em outra automação
      automation_id: '' as any,
    })),
    exported_at: new Date().toISOString(),
    version: EXPORT_VERSION,
  };
}

/**
 * Valida dados de importação
 */
export function validateImportData(data: any): { valid: boolean; error?: string } {
  if (!data) {
    return { valid: false, error: 'Dados inválidos: arquivo vazio' };
  }

  if (!data.automation) {
    return { valid: false, error: 'Dados inválidos: campo "automation" ausente' };
  }

  if (!data.automation.name || typeof data.automation.name !== 'string') {
    return { valid: false, error: 'Dados inválidos: nome da automação inválido' };
  }

  if (!data.nodes || !Array.isArray(data.nodes)) {
    return { valid: false, error: 'Dados inválidos: campo "nodes" deve ser um array' };
  }

  if (!data.edges || !Array.isArray(data.edges)) {
    return { valid: false, error: 'Dados inválidos: campo "edges" deve ser um array' };
  }

  // Validar estrutura dos nodes
  for (const node of data.nodes) {
    if (!node.id || !node.node_type || !node.node_subtype) {
      return { valid: false, error: 'Dados inválidos: node com estrutura incompleta' };
    }
  }

  // Validar estrutura das edges
  for (const edge of data.edges) {
    if (!edge.source_node_id || !edge.target_node_id) {
      return { valid: false, error: 'Dados inválidos: edge com estrutura incompleta' };
    }
  }

  return { valid: true };
}

/**
 * Prepara dados para importação (regenera IDs e ajusta referências)
 */
export function prepareImportData(
  data: AutomationExportData,
  targetAutomationId: string,
  options?: { pipelineMap?: Record<string, string>; stageMap?: Record<string, string> }
): { nodes: AutomationNode[]; edges: AutomationEdge[]; unmappedRefs: UnmappedRef[] } {
  const pipelineMap = options?.pipelineMap ?? {};
  const stageMap = options?.stageMap ?? {};
  const unmappedRefs: UnmappedRef[] = [];

  // Criar mapa de IDs antigos para novos
  const nodeIdMap = new Map<string, string>();

  // Regenerar IDs dos nodes
  const importedNodes = data.nodes.map(node => {
    const newId = crypto.randomUUID();
    nodeIdMap.set(node.id, newId);

    // Fase 74-05: remapear pipeline/stage + regenerar segredos (webhook_id).
    const remappedConfig = remapConfigRefs(node.config as unknown as Record<string, unknown>, pipelineMap, stageMap, newId, unmappedRefs);
    const safeConfig = regenerateNodeSecrets(remappedConfig, node.node_subtype);

    return {
      ...node,
      id: newId,
      config: safeConfig,
      automation_id: targetAutomationId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  });

  // Regenerar IDs das edges e atualizar referências
  const importedEdges = data.edges
    .map(edge => {
      const newSourceId = nodeIdMap.get(edge.source_node_id);
      const newTargetId = nodeIdMap.get(edge.target_node_id);

      // Só incluir edge se ambos os nodes existirem
      if (!newSourceId || !newTargetId) {
        return null;
      }

      return {
        ...edge,
        id: crypto.randomUUID(),
        automation_id: targetAutomationId,
        source_node_id: newSourceId,
        target_node_id: newTargetId,
        created_at: new Date().toISOString(),
      };
    })
    .filter((edge) => edge !== null);

  return {
    nodes: importedNodes as unknown as AutomationNode[],
    edges: importedEdges as unknown as AutomationEdge[],
    unmappedRefs,
  };
}

