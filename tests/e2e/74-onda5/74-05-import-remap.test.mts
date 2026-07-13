// Fase 74-05 — Prova de unidade: remap de pipeline/stage no import + regen webhook_id
// + extractPipelineStageRefs + templates carregáveis. (rodar: npx tsx <arquivo>)
import { prepareImportData, extractPipelineStageRefs, type AutomationExportData } from '../../../src/lib/automation/importExport.ts';
import { AUTOMATION_TEMPLATES } from '../../../src/lib/automation/templates/index.ts';

let pass = true;
const check = (n: string, ok: boolean, e = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`);
  if (!ok) pass = false;
};

const data: AutomationExportData = {
  automation: { name: 'T', description: '', trigger_type: 'new_message', trigger_config: { pipeline_id: 'P_OLD', to_stage: 'S_OLD' } },
  nodes: [
    { id: 'n1', node_type: 'action', node_subtype: 'create_deal', label: 'Criar deal', config: { pipeline_id: 'P_OLD', stage_id: 'S_OLD' }, position_x: 0, position_y: 0 } as any,
    { id: 'n2', node_type: 'trigger', node_subtype: 'webhook', label: 'Webhook', config: { webhook_id: 'WH_OLD' }, position_x: 100, position_y: 0 } as any,
    { id: 'n3', node_type: 'action', node_subtype: 'move_deal', label: 'Mover', config: { stage_id: 'S_UNKNOWN' }, position_x: 200, position_y: 0 } as any,
  ],
  edges: [{ id: 'e1', source_node_id: 'n1', target_node_id: 'n3', source_handle: 'out' } as any],
  exported_at: '2026-01-01T00:00:00Z', version: '1.0.0',
};

// 1) extractPipelineStageRefs descobre os ids referenciados
const refs = extractPipelineStageRefs(data);
check('extract pipelineIds inclui P_OLD', refs.pipelineIds.includes('P_OLD'), JSON.stringify(refs));
check('extract stageIds inclui S_OLD e S_UNKNOWN', refs.stageIds.includes('S_OLD') && refs.stageIds.includes('S_UNKNOWN'), JSON.stringify(refs));

// 2) prepareImportData com mapa remapeia pipeline/stage e regenera webhook_id
const out = prepareImportData(data, 'AUT_NEW', { pipelineMap: { P_OLD: 'P_NEW' }, stageMap: { S_OLD: 'S_NEW' } });
const dealNode = out.nodes.find((n) => n.node_subtype === 'create_deal')!;
check('create_deal pipeline_id remapeado P_OLD->P_NEW', dealNode.config.pipeline_id === 'P_NEW', JSON.stringify(dealNode.config));
check('create_deal stage_id remapeado S_OLD->S_NEW', dealNode.config.stage_id === 'S_NEW', JSON.stringify(dealNode.config));
const whNode = out.nodes.find((n) => n.node_subtype === 'webhook')!;
check('webhook_id regenerado (≠ WH_OLD)', whNode.config.webhook_id !== 'WH_OLD' && !!whNode.config.webhook_id, String(whNode.config.webhook_id));

// 3) ref não mapeada (S_UNKNOWN) é reportada
const unmapped = out.unmappedRefs.find((u) => u.oldValue === 'S_UNKNOWN');
check('ref não mapeada S_UNKNOWN reportada', !!unmapped, JSON.stringify(out.unmappedRefs));

// 4) edge ids regenerados e referências apontam pros novos node ids
const edge = out.edges[0];
const newDealId = dealNode.id;
check('edge remapeada para novos node ids', edge.source_node_id === newDealId && edge.id !== 'e1', JSON.stringify({ edge: edge.id, src: edge.source_node_id, newDealId }));

// 5) templates carregam e têm shape de export
check('>=3 templates definidos', AUTOMATION_TEMPLATES.length >= 3, `len=${AUTOMATION_TEMPLATES.length}`);
check('todo template tem data.nodes não-vazio', AUTOMATION_TEMPLATES.every((t) => Array.isArray(t.data.nodes) && t.data.nodes.length > 0));

console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
process.exit(pass ? 0 : 1);
