# Troubleshooting — Automations

Guia de erros comuns ao operar o automation engine em produção. Para cada sintoma: causa raiz, query/log que confirma, e fix prático.

## Estado-base de uma execution saudável

```sql
SELECT id, status, error_message, started_at, completed_at, paused_at, resume_at
FROM automation_executions_crmecoup
WHERE automation_id = '<uuid>'
ORDER BY started_at DESC
LIMIT 5;
```

- `status='completed'` + `error_message=null` → tudo certo.
- `status='running'` por mais de ~30s → travou ou edge function morreu.
- `status='paused'` + `resume_at` futuro → esperando `wait_until_time` ou `ai_question`.
- `status='failed'` + `error_message` → problema específico (ver abaixo).

Para granularidade por node:

```sql
SELECT n.node_subtype, ne.status, ne.duration_ms, ne.error_message,
       jsonb_pretty(ne.output_data)
FROM automation_node_executions_crmecoup ne
JOIN automation_nodes_crmecoup n ON n.id = ne.node_id
WHERE ne.execution_id = '<uuid>'
ORDER BY ne.started_at;
```

---

## 1. Erro `"Automation is not active"`

**Sintoma:** chamada ao `automation-executor` retorna 400 com `{"error":"Automation is not active"}`.

**Causa:** automation está com `is_active = false`. A guard impede execução de flows desativados (Fase 28).

**Diagnóstico:**

```sql
SELECT id, name, is_active FROM automations_crmecoup WHERE id = '<uuid>';
```

**Fix:** ativar pelo UI (toggle na lista de automations) ou via SQL:

```sql
UPDATE automations_crmecoup SET is_active = true WHERE id = '<uuid>';
```

---

## 2. Erro `"automation_id is required"`

**Sintoma:** chamada ao executor retorna 400 com esse erro.

**Causa:** body da chamada ao `/automation-executor` não tem `automation_id` ou tem string vazia.

**Diagnóstico:** ver logs do edge function (Supabase Dashboard → Edge Functions → `automation-executor` → Logs). Procurar pela request com status 400.

**Fix:** validar payload do caller:

```json
{
  "automation_id": "11111111-...",
  "trigger_data": { "org_id": "..." },
  "context": {}
}
```

Para debug local com `curl`, ver [`AUTOMATION_QUICKSTART.md`](../setup/AUTOMATION_QUICKSTART.md).

---

## 3. Execution fica em `pending` / `running` para sempre

**Sintoma:** row aparece em `automation_executions_crmecoup` mas `completed_at` nunca preenche e `error_message` é null.

**Causas possíveis:**

1. **Edge function nunca foi invocada** (auth bloqueou na borda) — Fase 26-01 fix não aplicado.
2. **Edge function travou** num `fetch` sem timeout (raríssimo após Fase 27 — `api_request` tem timeout próprio).
3. **Erro silencioso** dentro de um node (ex: `await` num Promise pendente).

**Diagnóstico — caminho 1 (auth):**

```sql
-- ver se a chamada via net.http_post da PL/pgSQL chegou no edge
SELECT * FROM net.http_request_queue ORDER BY created_at DESC LIMIT 5;
SELECT * FROM net.http_response WHERE created_at > now() - interval '5 minutes' ORDER BY created_at DESC;
```

Se o response status é 401, problema de JWT. `verifyJWTOrCron` em `_shared/auth.ts` precisa aceitar service role JWT — confirmar o deploy da Fase 26-01.

**Diagnóstico — caminho 2/3:** logs do edge function. Procurar última linha "🚀 Iniciando" sem o "✅ completed" correspondente.

**Fix:** redeploy do `automation-executor`:

```bash
supabase functions deploy automation-executor
```

Para limpar executions órfãs:

```sql
UPDATE automation_executions_crmecoup
SET status = 'failed', error_message = 'manually aborted: stuck in running'
WHERE id = '<uuid>' AND status IN ('running', 'pending')
  AND started_at < now() - interval '10 minutes';
```

---

## 4. Erro `"Nenhuma configuração de IA ativa encontrada para esta organização"`

**Sintoma:** node `ai_chat`, `ai_intent` ou `ai_knowledge_search` falha com esse erro.

**Causa:** org não tem row em `ai_configurations_crmecoup` com `is_active=true`.

**Diagnóstico:**

```sql
SELECT id, provider, model_name, is_active
FROM ai_configurations_crmecoup
WHERE org_id = '<uuid>';
```

**Fix:**

1. Em `/app/ai-hub`, configurar provider (OpenAI/Claude/Gemini) com API key válida.
2. Marcar como ativa.
3. Re-rodar a automation.

Se múltiplas configs ativas, executor pega a primeira com `.single()` — pode dar erro `multiple_rows`. Garantir que só uma é `is_active=true` por org.

---

## 5. Node `ai_question` não retoma após resposta

**Sintoma:** execution paused por `ai_question`, contato responde, mas execution continua paused.

**Causa raiz possível:**

1. **Webhook do canal não está chamando o resume** — `uazapi-webhook` ou `instagram-webhook` precisa procurar executions em `paused` com `awaiting_contact_id` matching e disparar retomada.
2. **Cron `resume-paused-executions` parado** — nunca processa o timeout.
3. **`awaiting_contact_id` não bate** — contact_id da nova mensagem é diferente.

**Diagnóstico:**

```sql
SELECT id, status, awaiting_answer_node_id, awaiting_contact_id, paused_at, resume_at
FROM automation_executions_crmecoup
WHERE status = 'paused' AND awaiting_answer_node_id IS NOT NULL;

-- Confirmar que o cron está rodando
SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'resume-paused-executions';

-- Logs do webhook receptor
-- Edge Functions → uazapi-webhook → Logs → procurar 'awaiting_contact_id'
```

**Fix:**

- Se cron sumiu, recriar via migration `20251015_resume_paused_executions.sql` ou equivalente.
- Se webhook não encontra a execution, conferir que `awaiting_contact_id` tem o mesmo formato (UUID, não phone).
- Forçar resume manual:

```sql
UPDATE automation_executions_crmecoup
SET status = 'running', resume_at = now() - interval '1 minute'
WHERE id = '<uuid>';
-- O cron vai processar no próximo tick.
```

---

## 6. Node `javascript` retorna `"javascript node disabled for this org"`

**Sintoma:** flow falha imediatamente ao chegar no node `javascript`.

**Causa:** feature flag por org. Default `false` por segurança (Fase 28). Liberação manual sob aceite de risco.

**Diagnóstico:**

```sql
SELECT id, javascript_node_enabled FROM organizations_crmecoup WHERE id = '<uuid>';
```

**Fix (super-admin com aceite de risco):**

```sql
UPDATE organizations_crmecoup
SET javascript_node_enabled = true
WHERE id = '<uuid>';
```

> **Avisos importantes:**
> - `new Function()` no edge function NÃO é sandbox forte. Atacante determinado pode achar caminhos de escape.
> - Patterns proibidos pegam casos óbvios (`constructor.constructor`, `__proto__`, `globalThis`, `import()`, `require()`, `process`, `Deno`).
> - Loop síncrono trava o event loop até o timeout do edge function (Supabase ~150s).
> - Use somente para orgs internas/confiáveis até migração para Deno Worker isolado (Fase 30+).

---

## 7. Webhook trigger retorna 400 `"webhook_id must be UUID"`

**Sintoma:** chamada externa para `/automation-webhook/<id>` falha com 400.

**Causa:** valor passado como `<id>` no path não é um UUID v4 válido. Antes da Fase 26-03 alguns webhook nodes tinham IDs livres.

**Diagnóstico:**

```sql
SELECT id, automation_id, config->>'webhook_id' AS webhook_id
FROM automation_nodes_crmecoup
WHERE node_subtype = 'webhook'
  AND (config->>'webhook_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
```

**Fix:** abrir o flow no UI, deletar o trigger webhook e adicionar novo (UI gera UUID automático). Ou via SQL:

```sql
UPDATE automation_nodes_crmecoup
SET config = jsonb_set(config, '{webhook_id}', to_jsonb(gen_random_uuid()::text))
WHERE id = '<node_uuid>';
```

Atualizar a URL no sistema externo com o novo UUID.

---

## 8. `send_message` não envia (mas execution completa com sucesso)

**Sintoma:** `automation_executions_crmecoup` mostra `completed`, `automation_node_executions_crmecoup` mostra `send_message` com `status='completed'`, mas o contato nunca recebe a mensagem.

**Causas possíveis:**

1. **Canal inativo ou desconectado** — UazAPI instance precisa estar `connected`.
2. **Contact sem `phone`** — `sendMessageToContact` falha silenciosamente em alguns paths.
3. **Mensagem caiu no `🤖 ` filter** — Inbox UI pode ocultar mensagens com prefixo bot.
4. **Template interpolado virou string vazia** — `{{contact.name}}` sem contact = `''`.

**Diagnóstico:**

```sql
-- Conferir mensagem no banco
SELECT id, body, direction, status, error_message, created_at
FROM messages_crmecoup
WHERE conversation_id = (
  SELECT conversation_id FROM messages_crmecoup
  WHERE contact_id = '<uuid>' ORDER BY created_at DESC LIMIT 1
)
ORDER BY created_at DESC LIMIT 5;

-- Conferir canal
SELECT id, name, type, status, error_at
FROM channels_crmecoup
WHERE org_id = '<uuid>';
```

**Fix:**

- Se `messages.status='failed'`, ler `error_message` (geralmente UazAPI reportou número inválido ou instance desconectada).
- Reconectar instance em `/app/channels`.
- Validar template com a saída de `automation_node_executions.output_data.message`.

---

## 9. `create_deal` falha com `"requires pipeline_id and stage_id"`

**Sintoma:** node falha com esse erro.

**Causa:** flow legado (anterior à Fase 26-02) configurava `stage` (string com nome) em vez de `stage_id` (UUID). O executor tem fallback que resolve por nome, mas falha se o nome também não bate.

**Diagnóstico:**

```sql
SELECT id, config FROM automation_nodes_crmecoup
WHERE node_subtype = 'create_deal'
  AND (config->>'stage_id' IS NULL OR config->>'pipeline_id' IS NULL);
```

**Fix:** abrir o node no UI e re-selecionar pipeline + stage (UI sempre grava UUIDs). Ou via SQL:

```sql
UPDATE automation_nodes_crmecoup
SET config = config
  || jsonb_build_object('pipeline_id', '<uuid>', 'stage_id', '<uuid>')
WHERE id = '<node_uuid>';
```

Mesmo problema vale para `move_deal` (`target_stage_id`).

---

## 10. Cron `scheduled` não dispara

**Sintoma:** automation `scheduled+is_active` nunca executa.

**Causas possíveis:**

1. **`cron_expression` inválida** — pg_cron ignora silenciosamente.
2. **Trigger BD da Fase 26-04 não rodou** — automation criada antes da migration.
3. **Cron job foi deletado manualmente.**
4. **Toggle is_active não regerou o job.**

**Diagnóstico:**

```sql
-- Listar todos os cron jobs do tipo automation
SELECT jobname, schedule, command, active
FROM cron.job
WHERE jobname LIKE 'automation_%';

-- Conferir se o job existe pra automation específica
SELECT jobname, schedule, active FROM cron.job
WHERE jobname = 'automation_<automation_uuid>';

-- Histórico de execuções do cron
SELECT * FROM cron.job_run_details
WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'automation_<uuid>')
ORDER BY start_time DESC LIMIT 5;
```

**Fix:**

- Se job não existe: toggle `is_active` (off → on) — o trigger BD recria.
- Se schedule é inválido: editar o node e ajustar `cron_expression`.
- Validar expressão em [crontab.guru](https://crontab.guru) antes de salvar.

---

## 11. SSRF blocked em `webhook_http` ou `api_request`

**Sintoma:** node retorna `{ webhook_called: false, error: "URL blocked by SSRF protection: ..." }` ou idêntico para `api_request`.

**Causa:** Fase 27 introduziu `validateUrl()` que bloqueia hosts internos (`localhost`, `127.0.0.1`, RFC1918 — 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, link-local 169.254.0.0/16, e domains `*.supabase.co`/`*.supabase.in` próprios).

**Diagnóstico:** logs do edge function mostram `SSRF blocked in webhook_http: <reason>`.

**Fix:**

- Confirmar URL alvo é público.
- Se precisar chamar serviço interno, expor via domínio público com auth.
- Se URL é template `{{variables.url}}` e a var vier vazia/maliciosa, validar a fonte da var (pode ser tentativa de exploit via webhook trigger).

---

## 12. Execution duplica (executa 2x mesmo evento)

**Sintoma:** mesma mensagem dispara 2 executions idênticas em `automation_executions_crmecoup`.

**Causas possíveis:**

1. **Trigger BD duplicado** — migrações de fix podem ter criado 2 triggers em `messages_crmecoup`.
2. **Webhook UazAPI sendo entregue 2x** (UazAPI faz retry se não recebe 200 rápido).
3. **Race condition na criação de execution** — Fase 28 introduz lock advisory para mitigar.

**Diagnóstico:**

```sql
-- Listar triggers em messages_crmecoup
SELECT trigger_name, event_manipulation, action_statement
FROM information_schema.triggers
WHERE event_object_table = 'messages_crmecoup';
```

Se aparecer mais de um trigger fazendo `call_automation_executor_simple` no mesmo evento, deletar duplicatas.

**Fix (após confirmar duplicata):**

```sql
DROP TRIGGER IF EXISTS <nome_duplicado> ON messages_crmecoup;
```

Para a fase 28 hardening: confirmar deploy das migrations de lock advisory em `automation_executor` antes de criar execution.

---

## Apêndice — Comandos úteis

### Ver últimas executions de uma automation

```sql
SELECT id, status, started_at, completed_at,
       (completed_at - started_at) AS duration,
       error_message
FROM automation_executions_crmecoup
WHERE automation_id = '<uuid>'
ORDER BY started_at DESC
LIMIT 20;
```

### Ver flow completo de um node execution

```sql
SELECT n.label, n.node_subtype, ne.status, ne.duration_ms,
       jsonb_pretty(ne.input_data) AS input,
       jsonb_pretty(ne.output_data) AS output,
       ne.error_message
FROM automation_node_executions_crmecoup ne
JOIN automation_nodes_crmecoup n ON n.id = ne.node_id
WHERE ne.execution_id = '<uuid>'
ORDER BY ne.started_at;
```

### Forçar retomada de execution paused

```sql
UPDATE automation_executions_crmecoup
SET resume_at = now() - interval '1 minute'
WHERE id = '<uuid>' AND status = 'paused';
-- pg_cron resume-paused-executions vai pegar no próximo tick (1×/min).
```

### Reset hard de uma execution

```sql
UPDATE automation_executions_crmecoup
SET status = 'failed', error_message = 'manual reset',
    completed_at = now()
WHERE id = '<uuid>';
```

### Ver health geral

```sql
SELECT
  status,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE started_at > now() - interval '1 hour') AS last_1h,
  COUNT(*) FILTER (WHERE started_at > now() - interval '24 hours') AS last_24h
FROM automation_executions_crmecoup
GROUP BY status
ORDER BY total DESC;
```

---

## ai_question — gotchas conhecidos (Fase 28-11)

Resultado dos sad paths testados em prod (smoke 28-11). Em todos os casos o flow sobrevive sem crash; o que muda é o conteúdo das `variables`.

### 1. IA retorna JSON malformado

`uazapi-webhook` faz `JSON.parse` da resposta da IA dentro de try/catch (linha ~824). Se falha, só loga `Failed to parse extraction JSON` e segue com `variables = { raw_answer: <text do lead> }`. Templates que usam `{{variables.<campo_extraido>}}` ficam vazios; quem usa `{{variables.raw_answer}}` ainda funciona.

### 2. Lead responde fora do contexto ("ok blz" quando perguntado o nome)

IA tenta extrair mesmo assim. Caso típico: pergunta `nome`, lead responde `ok blz`, IA retorna `{"nome":"E2E-28-11"}` (alucina baseado no prefixo). **`ai_question` é "first message wins"** — qualquer texto enviado pelo lead enquanto a execution está paused dispara o resume, mesmo se for ruído. Não há validação semântica de "isto é uma resposta válida". Recomendação: combinar com `if_else` checando `{{variables.<campo>}}` antes de seguir.

### 3. Timeout sem resposta com edge `source_handle='timeout'`

`resume_paused_executions` (pg_cron, 1x/min) detecta `awaiting_answer_node_id IS NOT NULL` e injeta `timeout_no_answer:true` em `trigger_data`. **Comportamento observado:** quando há edge `source_handle='timeout'` saindo do nó ai_question, todas as edges do nó são percorridas (a função `executeAutomation` faz `edges.filter(e => e.source_node_id === resumeFromNodeId)` sem filtrar por `source_handle`). Logo, na prática, a rota `timeout` é seguida E também qualquer outra rota — só funciona corretamente se a única edge for a `timeout`. **Workaround:** ter apenas uma edge saindo do ai_question e colocar lógica condicional pós-resume com `if_else` checando `{{trigger_data.timeout_no_answer}}`.

### 4. extract_fields vazio ou ausente

Bypassa a chamada à IA. `variables = { raw_answer: <text do lead> }`. Templates com variáveis não-existentes (`{{variables.foo}}`) **não interpolam** — ficam literalmente como `{{variables.foo}}` no body enviado. **Não há sanitização** dos `{{...}}` órfãos.

### 5. Múltiplos ai_question em sequência

Funciona como esperado: cada `ai_question` pausa, lead responde, vars do extract acumulam no `context_snapshot.variables`. Verificado: nome+idade extraídos corretamente, mensagem final renderiza `Olá Jonathan, 30 anos!`.

### 6. Lead manda mídia (imagem/áudio)

Webhook normaliza o body para um placeholder textual (ex: `📷 Imagem`) — o caption não chega como `messageText` dentro do bloco de resume. **Resultado:** `raw_answer` recebe o placeholder, não o caption. Para fluxos que esperam texto, considerar adicionar guard com `if_else` validando `{{message.body}}` antes do `ai_question`.

### context_snapshot pós-completion

**Importante:** `context_snapshot` só é atualizado quando o flow PAUSA. Após resume + completion, as `variables` mescladas (raw_answer + extracted) ficam apenas em memória durante a execução — o último estado escrito no DB é o snapshot do momento da pausa. Para auditar variables interpoladas, olhar o `body` da mensagem outbound em `messages_crmecoup` ou `output_data` em `automation_node_executions_crmecoup`.

---

## Quando escalar pro suporte

Levantar ticket / chamar dev quando:

- **Multiplas orgs** estão impactadas pelo mesmo erro.
- **Execution rate** caiu para <10% do baseline.
- **Edge function** está morto (deploy quebrado, dependency missing).
- **Cron** parou globalmente (não só uma automation).
- **JS sandbox** detecta tentativa de escape em logs.

Anexar no ticket:

1. `automation_id` + `execution_id`.
2. `error_message` da execution.
3. Output do node que falhou (`automation_node_executions.output_data`).
4. Logs do edge function (filtro por `execution_id`).
