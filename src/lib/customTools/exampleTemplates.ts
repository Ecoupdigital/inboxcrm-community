/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
/**
 * exampleTemplates — receitas prontas pra popular schema + template do builder.
 *
 * Consumido pelo OutputSchemaEditor (botao "Carregar exemplo") em fase 49-04.
 * Ao selecionar um template, o builder sobrescreve simultaneamente:
 *   - output_schema (JSON Schema do retorno)
 *   - output_template (template `{{step_N_output.field}}`)
 *
 * Cada exemplo descreve quando usar pra ajudar o user a escolher.
 */

export interface OutputExample {
  /** Slug estavel pra usar como key React e telemetria. */
  id: string;
  /** Texto curto do menu dropdown. */
  label: string;
  /** Descricao 1-linha sob o label. */
  description: string;
  /** JSON Schema do retorno (sempre type=object na raiz). */
  schema: Record<string, any>;
  /**
   * Template a aplicar. Pode ser objeto com placeholders `{{step_1_output.field}}`
   * ou string com placeholder de full-match preservando tipo cru.
   */
  template: any;
  /** Dica de quando o exemplo se aplica. */
  appliesWhen: string;
}

export const OUTPUT_EXAMPLES: OutputExample[] = [
  {
    id: 'viacep',
    label: 'ViaCEP — endereco por CEP',
    description: 'Mapeia response do ViaCEP pra um shape limpo de endereco',
    appliesWhen: 'Tool tem 1 step http_request pra https://viacep.com.br/ws/{cep}/json',
    schema: {
      type: 'object',
      required: ['cep', 'street', 'city', 'state'],
      properties: {
        cep: { type: 'string', description: 'CEP normalizado' },
        street: { type: 'string', description: 'Logradouro' },
        neighborhood: { type: 'string' },
        city: { type: 'string' },
        state: { type: 'string' },
      },
    },
    template: {
      cep: '{{step_1_output.cep}}',
      street: '{{step_1_output.logradouro}}',
      neighborhood: '{{step_1_output.bairro}}',
      city: '{{step_1_output.localidade}}',
      state: '{{step_1_output.uf}}',
    },
  },
  {
    id: 'weather',
    label: 'Weather — clima generico',
    description: 'Shape padrao pra qualquer API de clima',
    appliesWhen: 'Tool tem step http_request pra API de clima',
    schema: {
      type: 'object',
      required: ['temperature', 'condition'],
      properties: {
        temperature: { type: 'number' },
        condition: { type: 'string' },
        humidity: { type: 'number' },
        wind_speed: { type: 'number' },
        forecast_hours: { type: 'array', items: { type: 'object' } },
      },
    },
    template: {
      temperature: '{{step_1_output.current.temp_c}}',
      condition: '{{step_1_output.current.condition.text}}',
      humidity: '{{step_1_output.current.humidity}}',
      wind_speed: '{{step_1_output.current.wind_kph}}',
    },
  },
  {
    id: 'passthrough',
    label: 'Passthrough — repassar ultimo step',
    description: 'Equivalente legacy: retorna body do ultimo step. Util so pra fixar schema.',
    appliesWhen: 'Tool simples com 1 step e response ja vem no shape desejado',
    schema: {
      type: 'object',
      properties: {},
    },
    template: '{{step_1_output}}',
  },
];

/**
 * Lookup por id. Retorna `undefined` se nao encontrado.
 */
export function getOutputExample(id: string): OutputExample | undefined {
  return OUTPUT_EXAMPLES.find((ex) => ex.id === id);
}
