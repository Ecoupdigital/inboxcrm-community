import { describe, it, expect } from 'vitest';
import * as browserLib from './wacl-template-send';
import * as denoLib from '../../supabase/functions/_shared/wacl-template-send.ts';

const CATEGORY = 'MARKETING';
const COMPONENTS = [
  { type: 'HEADER', format: 'TEXT', text: 'Oi {{1}}' },
  { type: 'BODY', text: 'Seu pedido {{2}} chegou, {{1}}!' },
  { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Ver pedido' }] },
];
const CONTACT_DATA = { name: 'Maria', phone: '5551999999999', attributes: { pedido: '456' } };
const MAPPING = {
  headerText: { kind: 'fixed' as const, value: 'Cliente' },
  body: {
    '1': { kind: 'contact_field' as const, field: 'name' },
    '2': { kind: 'contact_field' as const, field: 'attributes_json.pedido' },
  },
  buttons: {},
};

describe('paridade src/lib ↔ _shared/wacl-template-send (Fase 99)', () => {
  it('parseTemplateParams produz o mesmo spec nos dois módulos', () => {
    const a = browserLib.parseTemplateParams(CATEGORY, COMPONENTS as never);
    const b = denoLib.parseTemplateParams(CATEGORY, COMPONENTS as never);
    expect(b).toEqual(a);
  });

  it('resolveMappingToParamValues resolve fixed + contact_field (dual-key attributes) identicamente', () => {
    const spec = browserLib.parseTemplateParams(CATEGORY, COMPONENTS as never);
    const a = browserLib.resolveMappingToParamValues(spec, MAPPING, CONTACT_DATA);
    const b = denoLib.resolveMappingToParamValues(spec, MAPPING, CONTACT_DATA);
    expect(b).toEqual(a);
    expect(a.headerText).toBe('Cliente');
    expect(a.body['1']).toBe('Maria');
    expect(a.body['2']).toBe('456');
  });

  it('buildSendComponents produz o mesmo payload de envio nos dois módulos', () => {
    const spec = browserLib.parseTemplateParams(CATEGORY, COMPONENTS as never);
    const values = browserLib.resolveMappingToParamValues(spec, MAPPING, CONTACT_DATA);
    const a = browserLib.buildSendComponents(spec, values);
    const b = denoLib.buildSendComponents(spec, values);
    expect(b).toEqual(a);
  });

  it('validateMappingCompleteness rejeita CAROUSEL e AUTHENTICATION nos dois módulos', () => {
    const carouselSpec = browserLib.parseTemplateParams('MARKETING', [
      { type: 'CAROUSEL', cards: [{ components: [{ type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://x.com/{{1}}' }] }] }] },
    ] as never);
    const emptyMapping = { body: {}, buttons: {} };
    expect(browserLib.validateMappingCompleteness(carouselSpec, emptyMapping)).toContain(
      'Templates com carrossel não são suportados em campanhas ainda',
    );
    expect(denoLib.validateMappingCompleteness(carouselSpec, emptyMapping)).toEqual(
      browserLib.validateMappingCompleteness(carouselSpec, emptyMapping),
    );

    const authSpec = browserLib.parseTemplateParams('AUTHENTICATION', []);
    expect(browserLib.validateMappingCompleteness(authSpec, emptyMapping)[0]).toMatch(/autenticação/);
    expect(denoLib.validateMappingCompleteness(authSpec, emptyMapping)).toEqual(
      browserLib.validateMappingCompleteness(authSpec, emptyMapping),
    );
  });

  it('validateMappingCompleteness aponta slots faltando (header e corpo)', () => {
    const spec = browserLib.parseTemplateParams(CATEGORY, COMPONENTS as never);
    const errors = browserLib.validateMappingCompleteness(spec, { body: {}, buttons: {} });
    expect(errors.some((e) => e.includes('Cabeçalho'))).toBe(true);
    expect(errors.some((e) => e.includes('{{1}}'))).toBe(true);
    expect(errors.some((e) => e.includes('{{2}}'))).toBe(true);
  });
});
