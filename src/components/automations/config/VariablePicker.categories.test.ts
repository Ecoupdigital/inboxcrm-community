import { describe, it, expect } from 'vitest';
import { buildVariableCategories, filterVariableCategories } from './VariablePicker';
import type { UpstreamOutput } from '@/lib/automation/nodeOutputs';
import type { CustomField } from '@/hooks/useCustomFields';

describe('buildVariableCategories (função pura, sem portal Radix)', () => {
  it('cria categoria "Saídas de nós anteriores" com o nome real do nó', () => {
    const upstream: UpstreamOutput[] = [
      { nodeId: 'ai', nodeLabel: 'Agente', subtype: 'ai_chat', name: 'resposta', sampleType: 'texto' },
    ];
    const categories = buildVariableCategories(upstream);
    expect(categories['Saídas de nós anteriores']).toBeDefined();
    const values = categories['Saídas de nós anteriores'].map((v) => v.value);
    expect(values).toContain('{{variables.resposta}}');
    expect(categories['Saídas de nós anteriores'][0].label).toBe('Agente · resposta');
  });

  it('sem args não quebra e não inclui a categoria de upstream', () => {
    const categories = buildVariableCategories();
    expect(categories['Saídas de nós anteriores']).toBeUndefined();
  });

  it('F2/F3: fakes removidas; {{channel_type}} presente', () => {
    const all = Object.values(buildVariableCategories()).flat().map((v) => v.value);
    expect(all).not.toContain('{{channel.name}}');
    expect(all).not.toContain('{{channel.type}}');
    expect(all).not.toContain('{{variables.custom_var}}');
    expect(all).not.toContain('{{variables.ai_response}}');
    expect(all).toContain('{{channel_type}}');
  });

  it('webhookVariables geram categoria Webhook', () => {
    const categories = buildVariableCategories(undefined, [{ path: 'lead.email', sample: 'a@b.com' }]);
    expect(categories['Webhook']).toBeDefined();
    expect(categories['Webhook'][0].value).toBe('{{webhook_payload.lead.email}}');
  });
});

// Fase 104-03b: mock mínimo mas completo de CustomField (mesma shape do hook useCustomFields).
function mockField(overrides: Partial<CustomField>): CustomField {
  return {
    id: 'cf_1',
    org_id: 'org_1',
    name: 'campo',
    field_type: 'text',
    entity_type: 'lead',
    description: null,
    is_private: false,
    is_always_visible: false,
    group_name: null,
    position: 0,
    options: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('buildVariableCategories: campos personalizados (Fase 104-03b)', () => {
  it('customFields lead+deal geram a categoria "Campos personalizados" com paths reais', () => {
    const fields: CustomField[] = [
      mockField({ id: 'cf_cpf', name: 'cpf', entity_type: 'lead' }),
      mockField({ id: 'cf_origem', name: 'Origem do Lead', entity_type: 'deal' }),
    ];
    const categories = buildVariableCategories(undefined, undefined, fields);
    expect(categories['Campos personalizados']).toBeDefined();
    const values = categories['Campos personalizados'].map((v) => v.value);
    expect(values).toContain('{{contact.attributes_json.cpf}}');
    expect(values).toContain('{{deal.attributes_json.Origem do Lead}}');
  });

  it('campo com nome contendo "." é excluído da categoria (split não resolve)', () => {
    const fields: CustomField[] = [
      mockField({ id: 'cf_versao', name: 'versao.app', entity_type: 'lead' }),
    ];
    const categories = buildVariableCategories(undefined, undefined, fields);
    expect(categories['Campos personalizados']).toBeUndefined();
  });

  it('sem customFields (undefined ou []), categoria "Campos personalizados" ausente', () => {
    expect(buildVariableCategories()['Campos personalizados']).toBeUndefined();
    expect(buildVariableCategories(undefined, undefined, [])['Campos personalizados']).toBeUndefined();
  });

  it('compat: chamada com 2 args continua funcionando (parâmetro novo é opcional)', () => {
    const categories = buildVariableCategories(
      [{ nodeId: 'ai', nodeLabel: 'Agente', subtype: 'ai_chat', name: 'resposta', sampleType: 'texto' }],
      [{ path: 'lead.email', sample: 'a@b.com' }]
    );
    expect(categories['Saídas de nós anteriores']).toBeDefined();
    expect(categories['Webhook']).toBeDefined();
    expect(categories['Campos personalizados']).toBeUndefined();
  });
});

describe('filterVariableCategories (Fase 104-03b)', () => {
  const fields: CustomField[] = [
    mockField({ id: 'cf_cpf', name: 'cpf', entity_type: 'lead', description: 'Documento' }),
  ];
  const base = buildVariableCategories(undefined, undefined, fields);

  it('query vazia retorna o objeto original', () => {
    expect(filterVariableCategories(base, '')).toEqual(base);
    expect(filterVariableCategories(base, '   ')).toEqual(base);
  });

  it('query case-insensitive mantém só categorias com match (por label)', () => {
    const filtered = filterVariableCategories(base, 'CONTATO');
    expect(Object.keys(filtered)).toContain('Contato');
    expect(filtered['Mensagem']).toBeUndefined();
  });

  it('query sem match em nenhuma categoria retorna {}', () => {
    expect(filterVariableCategories(base, 'zzz-inexistente-zzz')).toEqual({});
  });

  it('match por value (attributes_json) encontra os personalizados', () => {
    const filtered = filterVariableCategories(base, 'attributes_json');
    expect(filtered['Campos personalizados']).toBeDefined();
    expect(filtered['Campos personalizados'][0].value).toBe('{{contact.attributes_json.cpf}}');
  });
});
