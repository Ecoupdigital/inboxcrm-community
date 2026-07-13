// Fase 74-04 — Prova de unidade: lint pré-ativação por subtype + branch sem edge
// + regeneração de webhook_id. Funções puras (rodar com: npx tsx <arquivo>).
import { validateAutomation } from '../../../src/lib/automation/validator.ts';
import { regenerateNodeSecrets } from '../../../src/lib/automation/regenerateNodeSecrets.ts';

let pass = true;
const check = (n: string, ok: boolean, e = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${e ? ' :: ' + e : ''}`);
  if (!ok) pass = false;
};

const automation: any = { id: 'a1', name: 'Teste', trigger_type: 'new_message' };

// 1) send_message SEM channel → ERROR (bloqueia ativação)
const nodesMissing: any[] = [
  { id: 't', node_type: 'trigger', node_subtype: 'new_message', label: 'Gatilho', config: {} },
  { id: 's', node_type: 'action', node_subtype: 'send_message', label: 'Enviar', config: { message_template: 'oi' } },
];
const edgesMissing: any[] = [{ id: 'e1', source_node_id: 't', target_node_id: 's', source_handle: 'out' }];
const r1 = validateAutomation(automation, nodesMissing, edgesMissing);
const channelErr = r1.errors.find((e) => /campo obrigatório "channel/.test(e.message));
check('send_message sem channel gera ERROR', !!channelErr && !r1.valid, JSON.stringify(r1.errors.map((e) => e.message)));

// 2) send_message COM channel → sem erro de channel
const nodesOk: any[] = [
  { id: 't', node_type: 'trigger', node_subtype: 'new_message', label: 'G', config: {} },
  { id: 's', node_type: 'action', node_subtype: 'send_message', label: 'Enviar', config: { channel: 'c1', message_template: 'oi' } },
];
const r2 = validateAutomation(automation, nodesOk, [{ id: 'e', source_node_id: 't', target_node_id: 's', source_handle: 'out' }]);
check('send_message com channel NÃO gera erro de channel', !r2.errors.some((e) => /channel/.test(e.message)), JSON.stringify(r2.errors.map((e) => e.message)));

// 3) if_else só com ramo true ligado → WARNING de ramo 'false'
const nodesIf: any[] = [
  { id: 't', node_type: 'trigger', node_subtype: 'new_message', label: 'G', config: {} },
  { id: 'c', node_type: 'condition', node_subtype: 'if_else', label: 'Cond', config: { field_path: 'contact.name', operator: 'equals', value: 'x' } },
  { id: 'a', node_type: 'action', node_subtype: 'add_tag', label: 'Tag', config: { tag_id: 'tg1' } },
];
const edgesIf: any[] = [
  { id: 'e1', source_node_id: 't', target_node_id: 'c', source_handle: 'out' },
  { id: 'e2', source_node_id: 'c', target_node_id: 'a', source_handle: 'true' },
];
const r3 = validateAutomation(automation, nodesIf, edgesIf);
const falseWarn = r3.warnings.find((w) => /ramo 'false' sem conex/.test(w.message));
check("if_else só ramo true → WARNING ramo 'false'", !!falseWarn, JSON.stringify(r3.warnings.map((w) => w.message)));

// 4) regenerateNodeSecrets: webhook gera id novo; não-webhook intacto
const origId = 'fixed-webhook-id-123';
const newCfg = regenerateNodeSecrets({ webhook_id: origId, x: 1 }, 'webhook');
check('webhook_id regenerado (diferente do original)', newCfg.webhook_id !== origId && !!newCfg.webhook_id, `${origId} -> ${newCfg.webhook_id}`);
check('outros campos preservados', newCfg.x === 1);
const nonWebhook = regenerateNodeSecrets({ url: 'http://x', webhook_id: origId }, 'webhook_http');
check('não-webhook mantém config intacta', nonWebhook.webhook_id === origId);

console.log(pass ? '\n=== RESULT: PASS ===' : '\n=== RESULT: FAIL ===');
process.exit(pass ? 0 : 1);
