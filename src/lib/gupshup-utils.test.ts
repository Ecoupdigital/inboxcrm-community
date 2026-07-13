import { describe, it, expect } from 'vitest';
import {
  extractParamCount,
  extractTemplateBody,
  extractTemplateSample,
  extractSampleValues,
} from './gupshup-utils';

// components_json real de um template Gupshup (forma nativa: { data, sampleText })
const GUPSHUP_NATIVE = {
  cpr: false,
  data: 'Oi {{1}}! Aqui é o André da 442. Sobre a inscrição do {{2}} na seletiva, podemos continuar? ⚽',
  sampleText: 'Oi Sueli! Aqui é o André da 442. Sobre a inscrição do Jhordan na seletiva, podemos continuar? ⚽',
  enableSample: true,
};

describe('extractParamCount', () => {
  it('conta variáveis posicionais únicas', () => {
    expect(extractParamCount(GUPSHUP_NATIVE)).toBe(2);
  });
  it('retorna 0 sem variáveis / sem json', () => {
    expect(extractParamCount({ data: 'sem variavel' })).toBe(0);
    expect(extractParamCount(null)).toBe(0);
    expect(extractParamCount(undefined)).toBe(0);
  });
});

describe('extractTemplateBody', () => {
  it('pega o corpo da forma nativa Gupshup (data)', () => {
    expect(extractTemplateBody(GUPSHUP_NATIVE)).toContain('Oi {{1}}!');
  });
  it('pega o BODY de components no formato Meta (array)', () => {
    const meta = [
      { type: 'HEADER', text: 'Oi' },
      { type: 'BODY', text: 'Corpo {{1}} aqui' },
    ];
    expect(extractTemplateBody(meta as unknown as Record<string, unknown>)).toBe('Corpo {{1}} aqui');
  });
  it('pega o BODY quando components vem sob a chave components', () => {
    const meta = { components: [{ type: 'BODY', text: 'X {{1}}' }] };
    expect(extractTemplateBody(meta)).toBe('X {{1}}');
  });
  it('retorna string vazia sem corpo', () => {
    expect(extractTemplateBody(null)).toBe('');
    expect(extractTemplateBody({})).toBe('');
  });
});

describe('extractTemplateSample', () => {
  it('retorna o sampleText quando existe', () => {
    expect(extractTemplateSample(GUPSHUP_NATIVE)).toContain('Sueli');
  });
  it('retorna vazio quando não há sampleText', () => {
    expect(extractTemplateSample({ data: 'x' })).toBe('');
    expect(extractTemplateSample(null)).toBe('');
  });
});

describe('extractSampleValues', () => {
  it('alinha corpo x exemplo e devolve valor por variável', () => {
    const body = extractTemplateBody(GUPSHUP_NATIVE);
    const sample = extractTemplateSample(GUPSHUP_NATIVE);
    expect(extractSampleValues(body, sample)).toEqual(['Sueli', 'Jhordan']);
  });

  it('lida com variável no fim do texto', () => {
    const body = 'Olá {{1}}, seu código é {{2}}';
    const sample = 'Olá Maria, seu código é 12345';
    expect(extractSampleValues(body, sample)).toEqual(['Maria', '12345']);
  });

  it('lida com variável no começo do texto', () => {
    const body = '{{1}} chegou agora';
    const sample = 'Carlos chegou agora';
    expect(extractSampleValues(body, sample)).toEqual(['Carlos']);
  });

  it('retorna vazio quando falta corpo ou exemplo', () => {
    expect(extractSampleValues('', 'x')).toEqual([]);
    expect(extractSampleValues('Oi {{1}}', '')).toEqual([]);
  });

  it('não sugere exemplo enganoso quando o alinhamento quebra', () => {
    const body = 'Oi {{1}}, valor {{2}} fim';
    const sample = 'Oi Ana, TOTALMENTE DIFERENTE';
    // segmento ", valor " some no exemplo: sem como bounded a var 1, devolve vazio
    // em vez de grudar "Ana, TOTALMENTE DIFERENTE" como exemplo da var 1.
    expect(extractSampleValues(body, sample)).toEqual([]);
  });
});
