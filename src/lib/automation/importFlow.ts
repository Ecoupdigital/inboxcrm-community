// Fase 107-04: módulo PURO de preflight de import (zero supabase/react/fetch), consumido
// pelo wizard (107-04b) e pela galeria de templates. Roda o guard estrutural + o lint
// (validateAutomation) ANTES de instanciar qualquer coisa no banco, para o wizard mostrar
// avisos/erros num passo de revisão em vez de descobrir depois de criar a automação.
import type { Automation } from '@/types/automation';
import { validateImportData, type AutomationExportData } from '@/lib/automation/importExport';
import { validateAutomation, type ValidationError } from '@/lib/automation/validator';
import { getNodeByType } from '@/lib/automation/nodeTypes';

/**
 * Guard graceful de shape: true somente para o shape novo AutomationExportData.
 * Seeds legados do banco ({trigger:{...}, nodes:[{type,subtype}]}) retornam false SEM throw.
 */
export function isImportableExportData(data: unknown): data is AutomationExportData {
  return validateImportData(data).valid;
}

/**
 * Stub de Automation para rodar validateAutomation ANTES de instanciar
 * (o validador só usa name/trigger_type de forma relevante; demais campos neutros).
 */
export function buildValidationStub(data: AutomationExportData): Automation {
  return {
    id: 'import-preview',
    org_id: '',
    name: data.automation.name,
    description: data.automation.description ?? '',
    trigger_type: data.automation.trigger_type,
    trigger_config: data.automation.trigger_config ?? {},
    is_active: false,
    execution_count: 0,
    success_count: 0,
    error_count: 0,
    created_at: new Date(0).toISOString(),
    updated_at: new Date(0).toISOString(),
  } as unknown as Automation;
}

export interface ImportPreflightResult {
  /** false SOMENTE por falha estrutural (validateImportData). Erros de campo não bloqueiam:
   *  a automação nasce inativa e o lint pré-ativação segura depois. */
  ok: boolean;
  structuralError?: string;
  /** node_subtypes fora do catálogo (aviso, não bloqueia). */
  unknownSubtypes: string[];
  errors: ValidationError[];
  warnings: ValidationError[];
  nodeCount: number;
  edgeCount: number;
}

export function preflightImport(raw: unknown): ImportPreflightResult {
  const structural = validateImportData(raw);
  if (!structural.valid) {
    return {
      ok: false,
      structuralError: structural.error,
      unknownSubtypes: [],
      errors: [],
      warnings: [],
      nodeCount: 0,
      edgeCount: 0,
    };
  }

  const data = raw as AutomationExportData;
  const unknownSubtypes = [
    ...new Set(
      data.nodes
        .filter((n) => !getNodeByType(n.node_type, n.node_subtype))
        .map((n) => n.node_subtype),
    ),
  ];
  const { errors, warnings } = validateAutomation(buildValidationStub(data), data.nodes, data.edges);

  return {
    ok: true,
    unknownSubtypes,
    errors,
    warnings,
    nodeCount: data.nodes.length,
    edgeCount: data.edges.length,
  };
}
