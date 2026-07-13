import { describe, it, expect } from 'vitest';
import {
  emptyGupshupBuilderState,
  normalizeTemplateName,
  isValidElementName,
  detectVariables,
  nextVariableNumber,
  interpolateExamples,
  buildGupshupButtons,
  buildGupshupCreatePayload,
  validateGupshupBuilder,
  parseGupshupTemplate,
  type GupshupBuilderState,
} from './gupshup-template-builder';

function baseState(): GupshupBuilderState {
  return {
    ...emptyGupshupBuilderState(),
    name: 'retomada_atendimento',
    category: 'MARKETING',
    bodyText: 'Oi {{1}}! Sobre a inscrição do {{2}}, podemos continuar?',
    bodyExamples: { '1': 'Sueli', '2': 'Jhordan' },
  };
}

describe('normalizeTemplateName', () => {
  it('lowercase, espaços/hífen viram underscore, remove inválidos', () => {
    expect(normalizeTemplateName('Retomada Atendimento-442!')).toBe('retomada_atendimento_442');
  });
  it('corta em 512 chars', () => {
    expect(normalizeTemplateName('a'.repeat(600)).length).toBe(512);
  });
});

describe('isValidElementName', () => {
  it('aceita lowercase_underscore_digitos', () => {
    expect(isValidElementName('abertura_2026')).toBe(true);
  });
  it('rejeita maiúscula/espaço/símbolo', () => {
    expect(isValidElementName('Abertura 2026')).toBe(false);
    expect(isValidElementName('')).toBe(false);
  });
});

describe('detectVariables / nextVariableNumber', () => {
  it('detecta posicionais únicas em ordem', () => {
    expect(detectVariables('Oi {{1}} {{2}} {{1}}')).toEqual(['1', '2']);
  });
  it('próximo número = maior + 1', () => {
    expect(nextVariableNumber('Oi {{1}} e {{2}}')).toBe(3);
    expect(nextVariableNumber('sem variavel')).toBe(1);
  });
});

describe('interpolateExamples', () => {
  it('troca {{N}} pelo exemplo, mantém {{N}} quando vazio', () => {
    expect(interpolateExamples('Oi {{1}} e {{2}}', { '1': 'Ana' })).toBe('Oi Ana e {{2}}');
  });
});

describe('buildGupshupButtons', () => {
  it('mapeia os 3 tipos pro formato Gupshup', () => {
    expect(
      buildGupshupButtons([
        { kind: 'quick_reply', text: 'Sim' },
        { kind: 'url', text: 'Site', url: 'https://x.com' },
        { kind: 'phone_number', text: 'Ligar', phoneNumber: '+5551999' },
      ])
    ).toEqual([
      { type: 'QUICK_REPLY', text: 'Sim' },
      { type: 'URL', text: 'Site', url: 'https://x.com' },
      { type: 'PHONE_NUMBER', text: 'Ligar', phone_number: '+5551999' },
    ]);
  });
});

describe('buildGupshupCreatePayload', () => {
  it('monta content + example inline interpolado', () => {
    const p = buildGupshupCreatePayload(baseState());
    expect(p.elementName).toBe('retomada_atendimento');
    expect(p.content).toContain('{{1}}');
    expect(p.example).toBe('Oi Sueli! Sobre a inscrição do Jhordan, podemos continuar?');
    expect(p.templateType).toBe('TEXT');
    expect(p.enableSample).toBe(true);
    expect(p.header).toBeUndefined();
    expect(p.footer).toBeUndefined();
    expect(p.buttons).toBeUndefined();
  });

  it('inclui header/footer/buttons quando preenchidos', () => {
    const s = baseState();
    s.headerText = 'Novidade';
    s.footerText = 'Equipe 442';
    s.buttons = [{ kind: 'quick_reply', text: 'Quero' }];
    const p = buildGupshupCreatePayload(s);
    expect(p.header).toBe('Novidade');
    expect(p.footer).toBe('Equipe 442');
    expect(p.buttons).toEqual([{ type: 'QUICK_REPLY', text: 'Quero' }]);
  });

  it('exampleHeader troca a variável do header pelo exemplo', () => {
    const s = baseState();
    s.headerText = 'Oi {{1}}';
    s.headerExample = 'João';
    const p = buildGupshupCreatePayload(s);
    expect(p.exampleHeader).toBe('Oi João');
  });
});

describe('validateGupshupBuilder', () => {
  it('estado válido não gera erro', () => {
    expect(validateGupshupBuilder(baseState())).toEqual([]);
  });
  it('exige nome, corpo e exemplos', () => {
    const s = emptyGupshupBuilderState();
    const errs = validateGupshupBuilder(s);
    expect(errs.some((e) => /nome/i.test(e))).toBe(true);
    expect(errs.some((e) => /corpo/i.test(e))).toBe(true);
  });
  it('pega variáveis fora de ordem', () => {
    const s = baseState();
    s.bodyText = 'Oi {{2}}';
    s.bodyExamples = { '2': 'x' };
    expect(validateGupshupBuilder(s).some((e) => /fora de ordem/i.test(e))).toBe(true);
  });
  it('exige exemplo de cada variável', () => {
    const s = baseState();
    s.bodyExamples = { '1': 'Sueli' }; // falta {{2}}
    expect(validateGupshupBuilder(s).some((e) => /exemplo da variável \{\{2\}\}/.test(e))).toBe(true);
  });
  it('botão url sem URL falha', () => {
    const s = baseState();
    s.buttons = [{ kind: 'url', text: 'Site' }];
    expect(validateGupshupBuilder(s).some((e) => /URL/.test(e))).toBe(true);
  });
});

describe('parseGupshupTemplate', () => {
  it('recupera corpo da forma nativa Gupshup (data)', () => {
    const st = parseGupshupTemplate({
      name: 't',
      language: 'pt_BR',
      category: 'MARKETING',
      components_json: { data: 'Oi {{1}}' },
    });
    expect(st.bodyText).toBe('Oi {{1}}');
    expect(st.category).toBe('MARKETING');
  });
  it('recupera corpo+rodapé de components Meta', () => {
    const st = parseGupshupTemplate({
      name: 't',
      language: 'pt_BR',
      category: 'UTILITY',
      components_json: { components: [{ type: 'BODY', text: 'Corpo {{1}}' }, { type: 'FOOTER', text: 'Rodapé' }] },
    });
    expect(st.bodyText).toBe('Corpo {{1}}');
    expect(st.footerText).toBe('Rodapé');
  });
});
