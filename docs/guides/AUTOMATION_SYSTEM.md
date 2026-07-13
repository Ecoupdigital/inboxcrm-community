# Sistema de Automações — CRM eCoup

Documentação técnica do sistema de automações pós-Fase 26 (hardening).

Visual builder baseado em React Flow + execução no backend via PostgreSQL triggers + pg_cron + Edge Functions.

## Índice

- [Arquitetura](#arquitetura)
- [Auth flow (verifyJWTOrCron)](#auth-flow)
- [Trigger flow](#trigger-flow)
- [Cron flow (scheduled)](#cron-flow)
- [Wait flow (pause/resume)](#wait-flow)
- [Sistema de tags](#sistema-de-tags)
- [Webhook trigger](#webhook-trigger)
- [Schema importante](#schema-importante)
- [Tipos de nodes](#tipos-de-nodes)
- [Monitoramento / debug](#monitoramento-e-debug)

---

## Arquitetura

```
┌───────────────────┐
│  Frontend (React) │  Canvas com React Flow
└─────────┬─────────┘
          │
          ▼
┌───────────────────────────────────────┐
│  Supabase Postgres                    │
│  • automations_crmecoup               │
│  • automation_nodes / edges           │
│  • automation_executions              │
│  • automation_node_executions         │
│  • tags / contact_tags / deal_tags    │
│                                       │
│  Triggers BD disparam automaticamente:│
│   - messages INSERT → new_message     │
│   - contacts INSERT → new_contact     │
│   - deals UPDATE   → deal_stage_change│
│   - contact_tags INSERT → tag_added   │
│                                       │
│  pg_cron:                             │
│   - 1 job por automation scheduled    │
│   - resume-paused-executions (1×/min) │
└─────────┬─────────────────────────────┘
          │  (via net.http_post, service role JWT)
          ▼
┌───────────────────────────────────────┐
│  Edge Functions                       │
│  • automation-executor  — motor       │
│  • automation-webhook   — trigger HTTP│
│  • automation-process-queue — opcional│
└───────────────────────────────────────┘
```

Edge functions zumbi `automation-cron` e `automation-worker` foram removidas na Fase 26. Toda orquestração de disparo está no banco (triggers + pg_cron).

---

## Auth flow

Helper `verifyJWTOrCron` em `supabase/functions/_shared/auth.ts` aceita **3 caminhos** de autenticação:

| Caminho | Header | Uso |
|---|---|---|
| User JWT | `Authorization: Bearer <anon/user JWT>` | Chamadas do frontend autenticado |
| Service role JWT | `Authorization: Bearer <service_role JWT>` | Uma edge function invocando outra via `supabase.functions.invoke()` |
| CRON_SECRET | `x-cron-secret: <secret>` (ou header equivalente) | Jobs pg_cron / chamadas internas do banco |

Ordem de avaliação: user JWT → service role JWT → CRON_SECRET. Se nenhum bater, retorna 401.

O path `service_role` é crítico para que `automation-webhook`, `automation-executor` e as demais funcs internas consigam chamar umas às outras sem precisar compartilhar `CRON_SECRET` ou lidar com JWT de usuário.

**Fail-closed:** se `CRON_SECRET` não está setado no ambiente, qualquer tentativa via terceira via (cron) é negada.

---

## Trigger flow

Fluxo típico de uma mensagem WhatsApp chegando e disparando automation com trigger `new_message`:

1. Webhook UazAPI → edge function `uazapi-webhook` insere row em `messages_crmecoup`.
2. Trigger BD `trigger_automation_on_new_message` dispara em `AFTER INSERT`.
3. Função PL/pgSQL `call_automation_executor_simple(automation_id, trigger_data, context)` faz `net.http_post` para `automation-executor` usando **service role JWT** lido via env var.
4. `automation-executor` recebe o payload, valida auth via `verifyJWTOrCron` (caminho service role), cria `automation_executions_crmecoup` com status `running` e processa nós em sequência.
5. Cada nó executado gera row em `automation_node_executions_crmecoup` com status/duration/erro.

**Chave:** a execução é síncrona do ponto de vista do trigger BD — não há fila intermediária nem worker zumbi. O banco dispara direto a edge function via `pg_net`.

---

## Cron flow

Trigger `scheduled` agora é dinâmico: **1 pg_cron job por automation ativa**. Não existe mais `process_scheduled_automations()` / `automation-cron` edge function.

Como funciona:

- Tabela `automations_crmecoup` tem trigger BD (`sync_scheduled_cron_jobs`) que reage a INSERT / UPDATE / DELETE.
- Quando uma automation tipo `scheduled` é criada/ativada: `cron.schedule('automation_<id>', cron_expression, 'SELECT call_automation_executor_simple(...)')`.
- Quando desativada/deletada: `cron.unschedule('automation_<id>')`.
- O `cron_expression` vem de `trigger_config.cron_expression` (ex: `0 9 * * *` = todo dia às 9h).

Resultado: latência exata do cron expression, sem o poll de 1min que o `automation-cron` fazia.

Migration principal: `20260425000000_dynamic_pg_cron_for_scheduled_automations.sql`.

---

## Wait flow

Nó `wait_until_time` e outros delays longos usam **pause/resume** para não prender a edge function rodando:

1. Executor encontra nó `wait_until_time` → calcula timestamp alvo.
2. Atualiza `automation_executions_crmecoup`: `status = 'paused'`, `resume_at = <timestamp>`, `resume_node_id = <next>`.
3. Edge function retorna 200 (execução pausada).
4. Cron job `resume-paused-executions` roda a cada minuto: `SELECT resume_paused_executions()`.
5. A function busca execuções com `status='paused' AND resume_at <= NOW()` (limite 50/ciclo) e faz `net.http_post` para `automation-executor` com flag `resume=true`.
6. Executor retoma a partir de `resume_node_id`.

Migration: `20260425200000_pause_resume_executions.sql`.

Resoluções de erro na retomada: se `net.http_post` falhar, execution fica com status `failed` e `error_message = 'resume_paused_executions failed: ...'`.

---

## Sistema de tags

Antes da Fase 26 o executor tinha stubs `add_tag`/`remove_tag`. Agora tem backend real:

**3 tabelas novas** (migration `20260425100000_tags_system.sql`):

| Tabela | Uso |
|---|---|
| `tags_crmecoup` | Registro canônico de tags (org_id, name, color). Unique `(org_id, name)`. |
| `contact_tags_crmecoup` | Pivot contact ↔ tag. |
| `deal_tags_crmecoup` | Pivot deal ↔ tag. |

**Executor:**
- `add_tag`: resolve ou cria tag por nome → insere em pivot apropriado (contact_id ou deal_id do contexto).
- `remove_tag`: deleta linha do pivot.

**Trigger BD `tag_added`:**
- Dispara em `AFTER INSERT ON contact_tags_crmecoup` e `AFTER INSERT ON deal_tags_crmecoup`.
- Chama `call_automation_executor_simple` para automations com `trigger_type = 'tag_added'` filtrando pela tag.

**UI:**
- Página de Tags para CRUD manual (nome + cor).
- Nodes `add_tag` / `remove_tag` no builder usam picker de tag existente.

---

## Webhook trigger

Edge function `automation-webhook` recebe POST em `/automation-webhook/:webhook_id`.

**Mudanças na Fase 26:**
- `webhook_id` **deve ser UUID válido** — se não for, retorna `400 Invalid webhook id`.
- UI força geração de UUID ao criar automation webhook.
- Commit/rollback explícito no handler — não deixa execution em estado pendurado se o executor falhar.

Exemplo:

```bash
curl -X POST https://<project>.supabase.co/functions/v1/automation-webhook/<uuid> \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: <opcional, se configurado>" \
  -d '{"name": "João", "phone": "+5511999999999"}'
```

Resposta: `{ "success": true, "execution_id": "<uuid>" }`.

---

## Schema importante

Pontos que frequentemente dão bug em código de executor — **conferir antes de escrever node novo:**

### `deals_crmecoup`
- Chave de pipeline stage é **`stage_id` (UUID)**, NÃO `stage` (texto).
- `pipeline_id` é **obrigatório** ao criar deal. Se o node `create_deal` não receber, busca pipeline default da org.
- `contact_id` é opcional mas recomendado.

### `messages_crmecoup`
- `direction`: `'in'` ou `'out'`. Trigger `new_message` dispara APENAS em `direction='in'`.
- `body`: texto. Mídia vem em `media_url` + `media_type`.

### `automation_executions_crmecoup`
- `status`: `pending` | `running` | `paused` | `completed` | `failed`.
- Nó `stop` encerra com status **`completed`** (não `failed`). Fase 26 corrigiu tratando `STOP_NODE` exception como sinal de sucesso.

### `automation_nodes_crmecoup`
- `config`: JSONB livre, estrutura depende de `node_subtype`.
- `node_type`: `trigger | condition | action | delay | utility`.

---

## Tipos de nodes

27 subtypes no total. Os com executor implementado estão marcados. Demais são frontend-only (pendentes — Fase 27).

### Triggers (`node_type = trigger`)

| Subtype | Fonte de disparo | Executor |
|---|---|---|
| `new_message` | Trigger BD `messages_crmecoup` INSERT | ok |
| `new_contact` | Trigger BD `contacts_crmecoup` INSERT | ok |
| `deal_stage_change` | Trigger BD `deals_crmecoup` UPDATE `stage_id` | ok |
| `tag_added` | Trigger BD `contact_tags_crmecoup` / `deal_tags_crmecoup` INSERT | ok |
| `scheduled` | pg_cron dinâmico (1 job/automation) | ok |
| `webhook` | POST `/automation-webhook/:uuid` | ok |
| `manual` | Botão "Run now" no frontend | ok |

### Conditions

| Subtype | Status |
|---|---|
| `if_else` | ok |
| `text_contains` | ok |
| `business_hours` | ok |
| `ai_intent` | ok |
| `ai_agent_handoff` | ok |
| `channel_type` | frontend-only (Fase 27) |
| `switch` | frontend-only (Fase 27) |

### Actions

| Subtype | Status |
|---|---|
| `send_message` | ok (UazAPI + Instagram) |
| `send_message_media` | ok |
| `create_deal` | ok (usa `stage_id` + `pipeline_id`) |
| `move_deal` | ok |
| `update_contact` | ok |
| `add_tag` | ok (pós-Fase 26) |
| `remove_tag` | ok (pós-Fase 26) |
| `webhook_http` | ok |
| `ai_chat` | ok (agent + tool calling) |
| `ai_knowledge_search` | ok |
| `assign_user` | frontend-only |
| `start_campaign` | frontend-only |
| `create_activity` | frontend-only |
| `update_custom_field` | frontend-only |

### Delays

| Subtype | Status |
|---|---|
| `wait_time` | ok (pause/resume) |
| `wait_random` | ok (pause/resume) |
| `wait_until_time` | ok (pause/resume, pós-Fase 26) |

### Utility

| Subtype | Status |
|---|---|
| `note` | no-op (documentação) |
| `stop` | ok (termina execução com `completed`) |

---

## Monitoramento e debug

### Execuções recentes de uma automation

```sql
SELECT id, status, started_at, completed_at, error_message
FROM automation_executions_crmecoup
WHERE automation_id = '<uuid>'
ORDER BY started_at DESC
LIMIT 20;
```

### Por-nó de uma execução

```sql
SELECT
  n.node_subtype,
  ne.status,
  ne.duration_ms,
  ne.error_message
FROM automation_node_executions_crmecoup ne
JOIN automation_nodes_crmecoup n ON n.id = ne.node_id
WHERE ne.execution_id = '<uuid>'
ORDER BY ne.started_at;
```

### Jobs pg_cron ativos

```sql
SELECT jobid, schedule, jobname, active
FROM cron.job
WHERE jobname LIKE 'automation_%' OR jobname = 'resume-paused-executions';
```

### Execuções pausadas aguardando resume

```sql
SELECT id, resume_at, resume_node_id
FROM automation_executions_crmecoup
WHERE status = 'paused' AND resume_at <= NOW() + INTERVAL '5 min'
ORDER BY resume_at;
```

### Interpolação de variáveis

Todo campo `config` suporta `{{path.to.value}}`:

```
Olá {{contact.name}}! Seu deal {{deal.title}} mudou pra {{deal.stage_name}}.
```

Caminhos disponíveis em qualquer node: `contact`, `deal`, `message`, `channel`, `trigger_data`, variáveis setadas por nodes anteriores (ex: `ai_chat` salva em `{{ai_response}}`).

---

## Referências

- Quickstart para criar primeira automation: [AUTOMATION_QUICKSTART.md](../setup/AUTOMATION_QUICKSTART.md)
- Fase 26 (bugs corrigidos): `.plano/fases/26-hardening-automations/`
- Auth helper: `supabase/functions/_shared/auth.ts`
- Executor: `supabase/functions/automation-executor/index.ts`
