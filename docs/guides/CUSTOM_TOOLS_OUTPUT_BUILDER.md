# Custom Tools — Output Builder (fase 49)

Como definir a estrutura de resposta de uma custom tool e garantir que a IA
consumidora receba payload previsivel. Introduzido na fase 49
(`.plano/fases/49-output-builder-custom-tools/`).

## Quando usar

Use o Output Builder quando:

- A custom tool retorna estrutura especifica que outros consumidores dependem.
- Multiplos consumidores (IA + automation + outras tools) esperam contrato fixo.
- A IA precisa de garantia de campos pra raciocinar (ex: sempre `temperature`
  e `condition` retornados).
- Voce quer detectar regressao quando um step downstream muda de shape — schema
  validation runtime bloqueia o retorno mal-formado em vez de propagar.

Quando NAO usar: tools simples, com 1 consumidor, em fase de prototipo. Deixe
`output_template` vazio e siga o comportamento legacy (retorna ultimo stepResult
cru).

## Fluxo recomendado

1. Crie a custom tool em `/app/ai-tools/builder` (botao "nova tool").
2. Em **Basico**, defina `name`, `display_name`, `description`, `category`.
3. Em **Inputs**, declare os parametros que a IA fornece.
4. Em **Steps**, adicione os steps necessarios (http_request, transform, query,
   etc).
5. Vá pra **Output** e:
   - Defina `output_schema` (JSON Schema): que campos a tool retorna, types,
     `required`.
   - Defina `output_template`: como construir o payload a partir dos outputs
     dos steps. Use `{{step_N_output.field}}` pra puxar valores.
   - O **Preview ao vivo** mostra o payload final com mock data gerado pelos
     tipos dos steps.
6. Salve.

## Como funciona em runtime

O edge function `supabase/functions/custom-tool-executor/index.ts`:

1. Roda os steps na ordem definida pela tool.
2. Acumula `step_${id}_output` no context apos cada step.
3. Se `output_template` NAO e NULL e nao e vazio: aplica
   `interpolateConfig(template, context)` recursivamente.
4. Se `output_template` e NULL: retorna o ultimo stepResult cru (legacy).
5. Se `output_schema` e nao-trivial (tem `properties`, `required` ou `items`):
   valida o output via `validateAgainstSchema`.
6. Schema mismatch: HTTP 400 com `code: 'OUTPUT_VALIDATION_FAILED'`,
   `details: [{path, message}, ...]`, e o execution log marca
   `status='failed'`, `error_details.kind='output_validation_failed'`.

Schemas considerados "trivial" (`{}`, `{type:'object'}` sem properties) pulam
validacao pra nao quebrar tools antigas com schema default.

### Sintaxe de template

A interpolacao funciona em qualquer string dentro do template:

- `"{{step_1_output.body}}"` em uma string sozinha — full-match, preserva tipo
  cru (objeto, array, number).
- `"prefix {{step_1_output.name}} suffix"` — substitui inline via
  `String(value)`.
- `{ "k": "{{x.y.z}}" }` — walking recursivo em objects + arrays.
- Path nao-resolvido permanece literal `{{x.y}}` no output (UX: voce ve onde
  o template falhou).

### Sintaxe de schema

Subset suportado pelo validator (`supabase/functions/_shared/json-schema-validator.ts`):

- `type`: `object | array | string | number | integer | boolean | null`
- `required: string[]` em objects
- `properties: { key: subSchema }` em objects
- `items: subSchema` em arrays

NAO suportado (out of scope): `oneOf`, `anyOf`, `allOf`, `format`, `pattern`,
`enum`, refs.

## Templates de exemplo

O botao **Carregar exemplo** na aba Output traz 3 receitas:

### ViaCEP — endereco por CEP

Pra tools com 1 step http_request pra `https://viacep.com.br/ws/{cep}/json`:

```json
{
  "type": "object",
  "required": ["cep", "street", "city", "state"],
  "properties": {
    "cep": {"type": "string"},
    "street": {"type": "string"},
    "neighborhood": {"type": "string"},
    "city": {"type": "string"},
    "state": {"type": "string"}
  }
}
```

Template:

```json
{
  "cep": "{{step_1_output.cep}}",
  "street": "{{step_1_output.logradouro}}",
  "neighborhood": "{{step_1_output.bairro}}",
  "city": "{{step_1_output.localidade}}",
  "state": "{{step_1_output.uf}}"
}
```

### Weather — clima generico

Shape padrao pra qualquer API de clima.

### Passthrough — repassar ultimo step

Equivalente ao legacy mode, mas com schema fixo. Util quando o response do step
ja vem no shape desejado e voce so quer **declarar** o contrato sem mexer no
payload.

> **Atencao:** carregar um exemplo **sobrescreve** schema E template atuais.
> A UI mostra AlertDialog de confirmacao quando voce ja tem conteudo. Nao tem
> undo automatico — copie o conteudo antes se quiser preservar.

## Erros runtime — como diagnosticar

Quando uma tool retorna `400 OUTPUT_VALIDATION_FAILED`:

1. Olhe o `details[]` no response — cada entry tem `path` + `message`.
2. Verifique no Supabase `custom_tool_executions_crmecoup` o ultimo registro
   com `status='failed'` da tool. O campo `error_details.validation_errors`
   tem a lista completa.
3. Possiveis causas:
   - Template nao preenche um campo `required`.
   - Step downstream mudou de shape — path `{{step_X.foo}}` agora resolve
     pra `undefined` (deixa `{{...}}` literal).
   - Type mismatch — schema diz `number`, template retorna string.
4. Solucao: ajustar template OU relaxar schema (remover `required`, ampliar
   `type`).

## Limitacoes conhecidas

- Validator e simples (type, required, properties, items). Nao cobre `oneOf`,
  `format`, `pattern`, `enum`. Pra esses casos: defina schema permissivo +
  valide manualmente em um step `validate`.
- Schema editor e textarea (nao visual). Use [json-schema.org](https://json-schema.org/)
  pra referencia.
- Sem versionamento — sobrescrever schema afeta tools que ja estao sendo
  usadas em automations sem migration explicita.
- Template valido em runtime depende dos paths existirem nos outputs reais.
  Preview usa mock data — runtime pode divergir se step retornar shape
  inesperado da API externa.

## Referencias

- Plano: `.plano/fases/49-output-builder-custom-tools/`
- Edge function: `supabase/functions/custom-tool-executor/index.ts`
- Validator: `supabase/functions/_shared/json-schema-validator.ts`
- Frontend: `src/components/custom-tools/OutputSchemaEditor.tsx`,
  `OutputMappingBuilder.tsx`, `OutputPreview.tsx`
- Templates seed: `src/lib/customTools/exampleTemplates.ts`
- Arquitetura geral de AI tools: [AI_TOOLS_GLOBAL.md](../architecture/AI_TOOLS_GLOBAL.md)
