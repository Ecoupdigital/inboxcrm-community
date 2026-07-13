# Automation Quickstart

Guia rápido para criar, testar e debugar sua primeira automation no Inbox Deal Flow. Assume que o projeto já está rodando (frontend + Supabase). Para arquitetura completa ver [AUTOMATION_SYSTEM.md](../guides/AUTOMATION_SYSTEM.md).

## Conceitos em 30 segundos

Uma automation é um grafo de **nodes** conectados por **edges**. O grafo começa num **trigger** e flui por outros nodes até terminar (ou encontrar um nó `stop`).

| Tipo | Função | Exemplos |
|---|---|---|
| `trigger` | Entrada do flow. 1 por automation. | `new_message`, `new_contact`, `scheduled`, `webhook` |
| `condition` | Divide o caminho em ramos. | `if_else`, `text_contains`, `business_hours` |
| `action` | Faz algo no sistema ou mundo externo. | `send_message`, `create_deal`, `add_tag`, `ai_chat` |
| `delay` | Pausa o flow e retoma depois. | `wait_time`, `wait_until_time` |
| `utility` | Auxiliares. | `note`, `stop` |

Todo campo `config` de node suporta interpolação `{{contact.name}}`, `{{message.body}}`, `{{deal.stage_name}}` etc.

---

## Criar sua primeira automation

Exemplo: quando chega uma mensagem WhatsApp contendo "orçamento", responder com ajuda de IA.

### 1. Acessar o builder

No app, abrir `/app/automations` → clicar em **Nova Automação**.

Dar um nome descritivo (ex: "Auto-resposta — Orçamento"). Deixar **inativa** por enquanto.

### 2. Montar o flow no canvas

Arrastar nodes da sidebar esquerda pro canvas e conectar com as handles:

1. **Trigger: New Message** — dispara em toda mensagem `in` recebida.
2. **Condition: Text Contains** — config:
   - `field`: `message.body`
   - `keywords`: `["orçamento", "cotação", "quanto custa"]`
   - `case_sensitive`: `false`
3. **Action: AI Chat** — config:
   - `agent`: selecionar um AI agent existente (criar um em `/app/ai-hub` se preciso)
   - `input_field`: `{{message.body}}`
   - `output_variable`: `ai_response`
4. **Action: Send Message** — config:
   - `channel_id`: seu canal WhatsApp
   - `to`: `{{contact.phone}}`
   - `template`: `{{ai_response}}`

Conectar:
- `trigger → condition`
- `condition` (handle `true`) `→ ai_chat`
- `ai_chat → send_message`

Opcional: do handle `false` da condition, puxar pra um node `stop` pra encerrar silenciosamente quando não for sobre orçamento.

### 3. Salvar e ativar

Botão **Salvar**. Depois toggle **Ativar**. A partir desse momento o trigger BD em `messages_crmecoup` vai disparar o flow automaticamente.

---

## Testar

### Opção A — Mensagem real (recomendado)

Mandar uma mensagem WhatsApp real do celular pro número conectado contendo "quanto custa?". A resposta deve chegar em poucos segundos.

### Opção B — Run now (disparo manual)

Na lista de automations, cada row tem um botão **Run now** que roda com dados mockados/contexto vazio. Bom para smoke test, mas nodes que dependem de `contact` real podem falhar.

### Opção C — Test dialog (dry-run)

Abrir a automation → botão **Test**. Preencher `trigger_data` e `context` manualmente em JSON. Opções:
- **Dry run**: simula sem efeitos colaterais reais.
- **Execução real**: chama os handlers de verdade.

---

## Debugar quando não funciona

### 1. Conferir que a automation rodou

```sql
SELECT id, status, started_at, completed_at, error_message
FROM automation_executions_crmecoup
WHERE automation_id = '<uuid da automation>'
ORDER BY started_at DESC
LIMIT 10;
```

Status esperado: `completed`. Se aparece `failed`, ler `error_message`. Se **nenhuma row** apareceu após o trigger, o problema é anterior (trigger BD não disparou ou auth bloqueou a chamada pro executor).

### 2. Identificar o node que falhou

```sql
SELECT
  n.node_subtype,
  ne.status,
  ne.duration_ms,
  ne.error_message,
  ne.output_data
FROM automation_node_executions_crmecoup ne
JOIN automation_nodes_crmecoup n ON n.id = ne.node_id
WHERE ne.execution_id = '<id da execution>'
ORDER BY ne.started_at;
```

Procurar o primeiro com `status='failed'`.

### 3. Ver logs da edge function

No dashboard Supabase → Edge Functions → `automation-executor` → Logs. Filtrar por `execution_id` se souber. Os logs usam prefixos de emoji (🚀 início, ✅ sucesso, ❌ falha, ⚠️ aviso).

### 4. Problemas comuns

| Sintoma | Causa provável | Onde olhar |
|---|---|---|
| Execution nunca criada | Trigger BD não disparou ou `CRON_SECRET` / service role JWT bloqueando `net.http_post` | `cron.job_run_details`, pg logs |
| `create_deal` falhando com "column stage does not exist" | Código antigo usando `stage` em vez de `stage_id` | Código não atualizado pós-Fase 26 |
| Webhook 400 "Invalid webhook id" | `webhook_id` não é UUID válido | Editar automation, regenerar UUID |
| Execution ficou `paused` e nunca retoma | Cron job `resume-paused-executions` sumiu | `SELECT * FROM cron.job WHERE jobname = 'resume-paused-executions'` |
| Scheduled automation não dispara | pg_cron job não foi criado pelo trigger BD | `SELECT * FROM cron.job WHERE jobname LIKE 'automation_%'` |

### 5. Resetar uma execution travada

```sql
UPDATE automation_executions_crmecoup
SET status = 'failed', error_message = 'manually aborted'
WHERE id = '<uuid>' AND status IN ('running', 'paused');
```

---

## Nós novos da Fase 27

A Fase 27 expandiu o catálogo de nodes de 14 para 33+. Resumo dos principais com exemplo:

### Conditions

**`channel_type`** — filtra por canal (WhatsApp/Instagram).

```json
{ "type": "channel_type", "allowed_channels": ["whatsapp"] }
```

Branches: `'true'` / `'false'`. Útil para flows que respondem diferente em WhatsApp vs IG.

**`switch`** — múltiplas condições (case/switch).

```json
{
  "type": "switch",
  "field": "variables.intent",
  "cases": [
    { "value": "vendas", "handle": "vendas" },
    { "value": "suporte", "handle": "suporte" }
  ],
  "default_handle": "outros"
}
```

Branches: dinâmicos por `case.handle`. Substitui chains de `if_else`.

**`randomizer`** — A/B testing por pesos.

```json
{
  "type": "randomizer",
  "paths": [
    { "handle": "a", "weight": 70 },
    { "handle": "b", "weight": 30 }
  ]
}
```

70% vão pro handle `a`, 30% pro `b`. Útil para experimentar copy diferente.

### Actions

**`assign_user`** — atribui deal ou contact a um usuário da org.

```json
{ "type": "assign_user", "target_type": "deal", "user_id": "<uuid>" }
```

Valida que o user é membro da org via `memberships_crmecoup`.

**`update_custom_field`** — atualiza campo em `attributes_json` com template.

```json
{
  "type": "update_custom_field",
  "target_type": "contact",
  "field_name": "lead_source",
  "value": "{{trigger_data.utm_source}}"
}
```

**`api_request`** — versão hardened do `webhook_http` com timeout, retry e response_mapping.

```json
{
  "type": "api_request",
  "url": "https://api.exemplo.com/score/{{contact.id}}",
  "method": "GET",
  "response_mapping": { "score": "$.data.score" },
  "retry_count": 2,
  "timeout_ms": 8000
}
```

Backoff exponencial (1s, 2s, 4s, ...). JSONPath simplificado extrai campos para `variables`.

**`field_operations`** — DSL de manipulação de variáveis.

```json
{
  "type": "field_operations",
  "operations": [
    { "type": "increment", "target": "variables.touch_count", "value": 1 },
    { "type": "set", "target": "variables.last_seen", "value": "{{trigger_data.fired_at}}" }
  ]
}
```

Tipos: `set`, `increment`, `append`, `concat`, `delete`. Roots: `variables`, `contact`, `deal` (mutações em `contact`/`deal` são apenas em memória — não persistem).

**`create_activity`** — cria call/meeting/note/task ligado a contact/deal.

```json
{
  "type": "create_activity",
  "activity_type": "task",
  "title": "Follow-up {{contact.name}}",
  "due_at_template": "+24 hours"
}
```

`due_at_template` aceita relativo (`+2 hours`, `+1 day`) ou ISO absoluto.

**`start_campaign`** — clona uma campaign template e dispara `campaigns-process`.

```json
{ "type": "start_campaign", "campaign_id": "<template_uuid>" }
```

Útil para enviar broadcast a partir de trigger (ex: re-engajar inativos).

**`javascript`** — código JS customizado (ver "Limitações importantes" abaixo).

```json
{
  "type": "javascript",
  "code": "return { score: (input.contact?.attributes_json?.score || 0) + 10 };",
  "save_result_to": "calc_result"
}
```

**`ai_question`** — pergunta ao usuário, pausa execution, aguarda resposta no canal real.

```json
{
  "type": "ai_question",
  "question_text": "Qual seu CEP?",
  "extract_fields": ["cep"],
  "timeout_hours": 12
}
```

Pausa execution (`status='paused'`); webhook do canal retoma quando contato responde, ou cron timeout dispara `failed` após `timeout_hours`.

> Para schema detalhado de cada node ver [`docs/guides/AUTOMATION_NODES_REFERENCE.md`](../guides/AUTOMATION_NODES_REFERENCE.md).

---

## Limitações importantes

### `javascript` é opt-in por org

Por segurança, o node `javascript` exige flag `organizations.javascript_node_enabled = true`. Default é `false`. Liberação manual via super-admin com aceite de risco:

```sql
UPDATE organizations_crmecoup
SET javascript_node_enabled = true
WHERE id = '<uuid>';
```

**Riscos conhecidos:**

- `new Function()` no edge function compartilha o realm — não é sandbox forte.
- Patterns proibidos (`constructor.constructor`, `__proto__`, `globalThis`, `import()`, `require()`, `process`, `Deno`) bloqueados via regex no source — pode ter falsos positivos/negativos.
- Globais sombreados (`fetch`, `XMLHttpRequest`, `eval`, etc) — mas determinismo de escape via prototype chain é teoricamente possível.
- Loop síncrono trava o event loop até timeout do Supabase (~150s).
- Migração para Deno Worker isolado planejada na Fase 30+.

Use só em orgs internas/confiáveis até lá.

### `ai_question` precisa canal real e IA configurada

`ai_question` envia a pergunta via `sendMessageToContact` — exige:

1. `context.contact.id` no contexto (não funciona com triggers `scheduled` puros).
2. Canal ativo associado ao contato (UazAPI conectada ou Instagram autenticado).
3. Se a extração estruturada for usada (campo `extract_fields`), `ai_configurations_crmecoup` precisa ter config ativa.

Quando o contato responde, o webhook do canal (`uazapi-webhook`/`instagram-webhook`) precisa achar a execution paused com `awaiting_contact_id` matching e retomar. Se webhook não foi atualizado para isso, execution fica paused até `timeout_hours`.

### `wait_*` longos dependem do cron de resume

`wait_until_time` (e implicitamente `ai_question` por timeout) pausa a execution gravando `resume_at`. O pg_cron `resume-paused-executions` (1×/min) verifica e retoma. Se esse cron parar, executions ficam órfãs.

Confirmar:

```sql
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'resume-paused-executions';
```

### SSRF protection ativa em `webhook_http` e `api_request`

Hosts internos bloqueados: `localhost`, `127.0.0.1`, RFC1918 (`10.*`, `172.16-31.*`, `192.168.*`), link-local (`169.254.*`), e domínios próprios (`*.supabase.co`, `*.supabase.in`). Chamadas para esses retornam `{ webhook_called: false, error: "URL blocked..." }` (não-erro fatal).

### `update_contact` NÃO interpola templates

```json
{ "type": "update_contact", "updates": { "name": "{{contact.name}}" } }
```

O valor `'{{contact.name}}'` vai literal pro banco. Use `update_custom_field` ou `field_operations` quando precisar de interpolação.

### `match_all` em `text_contains` ignorado

Mesmo com `"match_all": true`, o executor sempre usa OR (`Array.some`). Issue conhecido — para AND lógico, encadear múltiplos `text_contains` com `if_else`.

---

## Bugs corrigidos na Fase 26

Esta fase ressuscitou o sistema de automations que estava com 0 execuções bem-sucedidas em prod. Lista resumida:

- **26-01** Auth — `verifyJWTOrCron` agora aceita service role JWT como caminho válido (permite edge function invocar outra internamente).
- **26-02** `create_deal` / `move_deal` usam `stage_id` (UUID) em vez de `stage` (texto); `pipeline_id` obrigatório.
- **26-03** Webhook trigger com UUID forçado no UI + commit/rollback explícito.
- **26-04** Cron dinâmico: 1 pg_cron job por automation `scheduled`, gerenciado por trigger BD. Removida edge function `automation-cron`.
- **26-05** Node `stop` termina com status `completed` (não `failed`).
- **26-06** Tags reais com 3 tabelas novas + executor `add_tag`/`remove_tag` + trigger BD `tag_added` + UI.
- **26-07** `wait_until_time` usa pause/resume com cron `resume-paused-executions` (1×/min).
- **26-08** Cleanup: deletadas edge functions zumbi `automation-cron` e `automation-worker`.

Detalhes completos em `.plano/fases/26-hardening-automations/`.

## Hardening da Fase 28

Após Fase 27 expandir o catálogo, a Fase 28 endureceu produção:

- Race conditions ao criar execution (lock advisory antes de insert).
- `start_campaign` agora idempotente (não cria N campaigns se chamado em loop).
- JS sandbox com defesa em camadas (feature flag, pattern blocking, global shadowing, timeout, output size limit).
- Regression test suite cobrindo todos os 39 nodes (smoke run em CI).
- Documentação completa: este quickstart + [`AUTOMATION_NODES_REFERENCE.md`](../guides/AUTOMATION_NODES_REFERENCE.md) + [`AUTOMATIONS.md`](../troubleshooting/AUTOMATIONS.md) (troubleshooting com 12 cenários).

Detalhes em `.plano/fases/28-prod-ready-automations/`.
