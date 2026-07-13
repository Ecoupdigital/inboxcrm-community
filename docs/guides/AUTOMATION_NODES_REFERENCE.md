# Automation Nodes Reference

Manual completo dos **73 tipos de nodes** disponíveis no automation engine do Inbox Deal Flow, regenerado na Fase 104 (2026-07-10) a partir da verdade-fonte do código (não do design doc nem de fases antigas). Cada entrada documenta `node_subtype`, schema de config, saídas/handles, variáveis expostas e limitações conhecidas.

> Este documento é **regenerável**: toda vez que o catálogo mudar, refaça a leitura de:
> - [`src/lib/automation/nodeTypes.ts`](../../src/lib/automation/nodeTypes.ts) — catálogo (`NODE_CATEGORIES`) e `defaultConfig` de cada nó.
> - [`src/lib/automation/schemas/`](../../src/lib/automation/schemas/) (`triggers.ts`, `conditions.ts`, `actions.ts`, `delays.ts`, `utility.ts`) — schema Zod real por subtype, espelhado em [`supabase/functions/automation-executor/_schemas.ts`](../../supabase/functions/automation-executor/_schemas.ts) (contrato 74-01).
> - [`supabase/functions/automation-executor/index.ts`](../../supabase/functions/automation-executor/index.ts) — comportamento em runtime (o `case` de cada subtype).
> - [`src/lib/automation/dynamicHandles.ts`](../../src/lib/automation/dynamicHandles.ts) e [`validator.ts`](../../src/lib/automation/validator.ts) — handles dinâmicos e regras de lint pré-ativação.
> - [`src/lib/automation/nodeOutputs.ts`](../../src/lib/automation/nodeOutputs.ts) — variáveis que cada nó grava em `context.variables` (fonte do VariablePicker).
>
> Contagem real na regeneração: `grep -oE "subtype:\s*'[a-z0-9_]+'" src/lib/automation/nodeTypes.ts | sort -u | wc -l` → 73 (8 triggers + 33 conditions + 22 actions + 3 delays + 5 advanced + 2 utility). Travado por [`src/lib/automation/typesCatalog.drift.test.ts`](../../src/lib/automation/typesCatalog.drift.test.ts) (unions de `types/automation.ts`) e por [`nodesReferenceCoverage.test.ts`](../../src/lib/automation/nodesReferenceCoverage.test.ts) (este doc cobre 100% do catálogo, nos dois sentidos).

## Convenções

- **Interpolação:** strings de template suportam `{{path.to.value}}` via `interpolateTemplate()` (`supabase/functions/_shared/interpolate.ts`). Roots disponíveis no `ExecutionContext`: `contact`, `deal`, `message`, `conversation`, `user`, `variables`, `trigger_data`, `channel_id`, `channel_type`, `org_id`, `automation_id`. Path de 1 segmento sem match direto cai em `variables.<nome>` automaticamente. `{{...}}` sem correspondência mantém o literal (exceto quando a ação passa `blankUnresolved:true` — aí vira `''`, usado nos textos que vão de fato pro cliente, pra não vazar a chave).
- **Required vs Default:** **Required** = grupo(s) OR de `REQUIRED_FIELDS_BY_SUBTYPE` em `validator.ts` (lint pré-ativação, bloqueia a automação de ser ativada — não é o mesmo que o schema Zod, que é `.passthrough()` + `.optional()` em quase todo campo para manter compat com automações antigas). **Default** = valor do `defaultConfig` em `nodeTypes.ts` (semeado quando o nó é criado no editor) ou o default aplicado pelo executor quando o campo vem vazio.
- **Saída/handle:** nome do `source_handle` do edge de saída. Conditions retornam `branch: 'true'|'false'` (ou um handle dinâmico — switch/randomizer/deal_in_stage/ai_intent/ai_agent_handoff); a maioria das actions tem saída única (`null`/qualquer handle) mas `conversation`, `send_message` (com botões) e `for_each` são multi-saída (`MULTI_OUTPUT_ACTION_SUBTYPES`).
- **Variáveis expostas:** o que o nó grava em `context.variables`, disponível para os nós seguintes via `{{nome_da_variavel}}` ou pelo VariablePicker (categoria "Saídas de nós anteriores", `nodeOutputs.ts`).
- **Dry-run:** nós em `SIDE_EFFECT_SUBTYPES` (quase todas as actions) são curto-circuitados em `context.simulate === true` — reportam `{ simulated: true, would: {...} }` sem gravar/enviar nada de verdade.

---

## Sumário

- [Triggers](#triggers) (8) — `new_message`, `deal_stage_change`, `deal_outcome`, `new_contact`, `tag_added`, `scheduled`, `webhook`, `manual`
- [Conditions](#conditions) (33) — `if_else`, `text_contains`, `business_hours`, `channel_type`, `switch`, `has_tag`, `has_open_deal`, `is_customer`, `contact_age`, `message_matches_regex`, `deal_in_stage`, `deal_value_threshold`, `days_in_stage`, `days_since_last_deal`, `tag_added_recently`, `tag_count`, `sla_waiting`, `conversation_idle`, `unread_aging`, `is_returning_contact`, `has_open_task`, `message_count`, `unanswered_streak`, `delivery_failing`, `replied_to_template`, `frequency_cap`, `in_active_campaign`, `date_blocklist`, `date_field_proximity`, `assignee_role`, `assignee_load`, `ai_intent`, `ai_agent_handoff`
- [Actions](#actions) (22) — `conversation`, `send_message`, `send_message_media`, `send_template`, `create_deal`, `move_deal`, `create_contact`, `update_contact`, `add_tag`, `remove_tag`, `assign_user`, `start_campaign`, `webhook_http`, `create_activity`, `update_custom_field`, `set_deal_outcome`, `add_deal_product`, `remove_deal_product`, `set_deal_adjustments`, `ai_chat`, `ai_knowledge_search`, `ai_question`
- [Delays](#delays) (3) — `wait_time`, `wait_random`, `wait_until_time`
- [Advanced](#advanced) (5) — `randomizer`, `api_request`, `field_operations`, `javascript`, `for_each`
- [Utility](#utility) (2) — `note`, `stop`

---

## Triggers

Cada automação tem **exatamente um trigger**. Triggers não têm `execute*()` próprio no runtime — `executeTrigger()` só retorna `{ triggered: true }`; quem de fato dispara a automação é infraestrutura fora do nó: trigger de banco (INSERT/UPDATE), `pg_cron` (scheduled) ou o edge `automation-webhook` (webhook). O filtro por config acontece em `automation_trigger_matches()` (SQL), não no executor.

### Nova Mensagem (`new_message`)

- **Categoria:** trigger
- **O que faz:** dispara a cada mensagem inserida em `messages_crmecoup` (trigger `trigger_automation_on_new_message`). Ignora notas privadas (`private=true`) e mensagens enviadas pela própria automação/campanha (guard anti-loop via `metadata_json.automation_sent`/`campaign_id`). Conversas órfãs (`channel_id IS NULL`) nunca disparam.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `direction` | `'in' \| 'out' \| 'both'` | não | `'in'` | filtro de direção; `'both'` aceita as duas |
| `channel` | string (`channel_type`) | não | – | filtra por tipo de canal (`whatsapp`, `whatsapp_cloud`, `whatsapp_gupshup`, `ig`), case-insensitive |

```json
{ "type": "new_message", "direction": "in" }
```

- **Saída/handle:** única (segue direto pro próximo nó).
- **Contexto injetado:** `context.message` (row completa), `context.contact`, `context.channel`, `context.conversation`; `trigger_data.message_id/body/media_url/direction/channel_id/channel_type`.
- **Gotchas:** sem `direction` configurado, só dispara em mensagens `in` (comportamento histórico). Campos antigos do doc (`channel_ids[]`, `keywords[]`, `regex_pattern`) **não existem** no schema atual — filtre por texto com um `if_else`/`text_contains` depois do trigger.

---

### Mudança de Stage (`deal_stage_change`)

- **Categoria:** trigger
- **O que faz:** dispara em UPDATE de `deals_crmecoup.stage_id` (trigger `trigger_automation_on_deal_stage_change`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `pipeline_id` | uuid | não | – | só dispara neste pipeline |
| `from_stage` | uuid | não | – | só dispara vindo deste stage (`old_stage`) |
| `to_stage` | uuid | não | – | só dispara indo para este stage (`new_stage`) |

```json
{ "type": "deal_stage_change", "to_stage": "00000000-0000-0000-0000-000000000abc" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `trigger_data.deal_id/pipeline_id/old_stage/new_stage`; `context.deal`.
- **Gotchas:** sem contato explícito no gatilho, `context.contact` só é populado se `deals_crmecoup.contact_id` resolver — nós que dependem de contato funcionam normalmente aqui (diferente de `webhook`/`scheduled`/`manual`).

---

### Negócio Ganho/Perdido (`deal_outcome`)

- **Categoria:** trigger
- **O que faz:** dispara quando `deals_crmecoup.outcome` MUDA para `won` ou `lost` (trigger `automation_trigger_deal_outcome`, `AFTER UPDATE OF outcome` + guard `IS DISTINCT FROM`, migration `20260713000000`). Reabertura (`outcome` voltando para `open`) e re-salvar o mesmo desfecho NÃO disparam.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `outcome` | `'won' \| 'lost' \| ''` | não | `''` (qualquer desfecho) | filtra por desfecho; vazio dispara em ganho E perdido |
| `pipeline_id` | uuid | não | – | só dispara para negócios deste pipeline |

```json
{ "type": "deal_outcome", "outcome": "won" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `trigger_data.deal_id/outcome/old_outcome/loss_reason_id/loss_reason_name/closed_at/pipeline_id/stage_id/timestamp`; `context.deal` (row completa), `context.contact` (se o deal tem contato).
- **Gotchas:** (1) **Ciclo:** automação com este gatilho que executa "Ganhar/Perder Negócio" (`set_deal_outcome`) pode re-disparar a si mesma em cadeia; não existe proteção sistêmica cross-execução (o validator emite warning). Mitigação recomendada: filtros do gatilho que excluam o resultado da ação, ou frequency cap (`once_per_contact`/`cooldown_minutes`, exige flag de org `automation_frequency_cap` e deal COM contato). (2) O nó só dispara depois que a migration `20260713000000` for aplicada no ambiente (via psql, runbook da fase); sem ela a automação salva mas nunca executa. (3) Deal sem contato: `context.contact` vazio, nós dependentes de contato falham (mesma semântica do `deal_stage_change`).

---

### Novo Contato (`new_contact`)

- **Categoria:** trigger
- **O que faz:** dispara em INSERT de `contacts_crmecoup`, qualquer origem (manual, webhook, importação CSV). Sem filtro de config (Fase 100-05 TRG-05 removeu `source`/`has_tag` — eram campos mortos, nenhum form os expunha).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| (nenhum) | – | – | – | trigger sem filtro — use `if_else`/`has_tag` depois se precisar restringir |

```json
{ "type": "new_contact" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `context.contact` carregado; `trigger_data.contact_id`, `org_id`.

---

### Tag Adicionada (`tag_added`)

- **Categoria:** trigger
- **O que faz:** dispara quando uma tag é aplicada a um **CONTATO** (via `contact_tags_crmecoup`). Tags de deal (`deal_tags_crmecoup`) **não disparam este trigger** hoje — fast-follow documentado no próprio `nodeTypes.ts`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `tag_name` | string | não | – | filtra por nome da tag (case-insensitive) |

```json
{ "type": "tag_added", "tag_name": "VIP" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `trigger_data.tag_id`, `tag_name`, `target_type`, `target_id`; `context.contact`.

---

### Agendado (`scheduled`)

- **Categoria:** trigger
- **O que faz:** cada automação `scheduled + is_active=true` tem **1 job dedicado em `pg_cron`** (trigger de banco cria/atualiza/remove o job dinamicamente, Fase 26). O filtro por `automation_id` já acontece no job — não há filtro adicional em `automation_trigger_matches()`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `cron_expression` | string (cron 5 campos) | sim | `'0 9 * * *'` | expressão pg_cron |
| `schedule_type` | `'interval' \| 'cron' \| 'specific_time'` | não | – | modo de configuração no form |
| `interval_minutes` | number | não | – | usado quando `schedule_type='interval'` |
| `specific_time` | string | não | – | usado quando `schedule_type='specific_time'` |
| `timezone` | IANA | não | `'America/Sao_Paulo'` | fuso para resolver o cron |

```json
{ "type": "scheduled", "cron_expression": "0 9 * * *", "timezone": "America/Sao_Paulo" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `trigger_data.fired_at`, `automation_id`. **Sem contato por padrão** — encadeie um `create_contact`/`webhook_http` ou trate `context.contact` como ausente.
- **Gotchas:** cron expression inválida falha silenciosamente na criação do job — confira `cron.job` no banco. Nós contact-dependent (`update_contact`, `send_message*`, `add_tag`, `ai_question`, `conversation`) disparam warning no `validator.ts` (seção 11) quando o único trigger é `scheduled`/`webhook`/`manual` e não há `create_contact` antes.

---

### Webhook (`webhook`)

- **Categoria:** trigger
- **O que faz:** endpoint HTTP público `POST /functions/v1/automation-webhook/:webhook_id`. Cada `webhook_id` (UUID gerado na criação do nó) dispara **só a automação daquele endpoint** — sem `webhook_id` configurado (rascunho), o trigger nunca casa com nada. Rate-limit de 30 req/min por IP.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `webhook_id` | uuid | sim (gerado automaticamente) | `''` | identifica o endpoint; gerado ao criar o nó |
| `webhook_secret` | string | não | – | autenticação real: header `X-Webhook-Secret` deve bater (o campo antigo `authentication` era config morta, removido na Fase 85) |
| `payload_variables` | `{path,label?,sample?}[]` | não | – | variáveis do payload registradas via JSON de exemplo (UI), viram atalhos no VariablePicker |

```json
{ "type": "webhook", "webhook_id": "3b7c...-uuid" }
```

- **Saída/handle:** única.
- **Contexto injetado:** `trigger_data` = corpo bruto do POST (mais `webhook_id`, `org_id`). `context.contact` **não é populado automaticamente** — use `create_contact` para resolver um contato a partir do payload.
- **Gotchas:** UUID malformado no path retorna 400 antes de tocar o banco. `webhook_id` aparece em dois lugares (o path da URL e `config.webhook_id`) — precisam ser o mesmo valor.

---

### Manual (`manual`)

- **Categoria:** trigger
- **O que faz:** dispara pelo botão "Testar/Executar" da automação (ou invocação direta do `automation-executor` com `trigger_type: 'manual'`). Sem filtro de config.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| (nenhum) | – | – | – | – |

```json
{ "type": "manual" }
```

- **Saída/handle:** única.
- **Contexto injetado:** o que for passado no `trigger_data`/`context` da chamada manual (tipicamente um contato de teste escolhido no dialog de teste).

---

## Conditions

Todas as conditions retornam `{ branch, output }`. As 27 primeiras (tabela abaixo) são booleanas (`'true'`/`'false'`); `switch`, `deal_in_stage`, `ai_intent` e `ai_agent_handoff` são multi-branch (handle dinâmico, ver `dynamicHandles.ts`). O `validator.ts` avisa (warning) quando falta edge nos branches `true`/`false` de uma condição booleana, ou num case/default de uma multi-branch.

### Se/Senão (`if_else`)

- **Categoria:** condition
- **O que faz:** compara `config.field_path` (ou alias legado `field`) contra `value` usando `operator`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `field_path` / `field` | string | sim (um dos dois + `operator`) | `'message.body'` | path no contexto |
| `operator` | enum | sim | – | `equals\|not_equals\|contains\|not_contains\|greater_than\|less_than\|is_empty\|is_not_empty\|key_exists\|key_not_exists` (os 2 últimos, Fase 101 EXT) |
| `value` | string | não | – | valor comparado (ignorado em `is_empty`/`is_not_empty`/`key_exists`/`key_not_exists`) |

- **Saída/handles:** `true`/`false`.
- **Gotchas:** `key_exists`/`key_not_exists` checam a CHAVE existir no objeto pai (mesmo se vazia/`null`), via `hasOwnProperty` — diferente de `is_empty`, que olha o valor.

---

### Texto Contém (`text_contains`)

- **Categoria:** condition
- **O que faz:** normaliza (lowercase + remove acentos, salvo `case_sensitive`) e casa `keywords` contra o texto de `field_path`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `field_path` / `field` | string | não | `'message.body'` | path no contexto |
| `keywords` | string (`"a, b"`) ou array | sim | – | normalizado internamente (`normalizeKeywords`) |
| `match_mode` | `'any'\|'all'\|'exact'` | não | `'any'` | `exact` compara string inteira, `all`/`any` casam substring |
| `case_sensitive` | boolean | não | `false` | – |

- **Saída/handles:** `true`/`false`.
- **Gotchas:** o `defaultConfig` do catálogo ainda semeia `match_all` (campo antigo, inerte — ignorado pelo executor); o campo que de fato importa é `match_mode`. Fold de acentos usa faixa Unicode explícita (NFD, remove `U+0300..U+036F`) — "preço" casa "preco".

---

### Horário Comercial (`business_hours`)

- **Categoria:** condition
- **O que faz:** avalia 3 modos conforme `time_type`, sempre no timezone resolvido (`config.timezone` > `organizations_crmecoup.timezone` > `America/Sao_Paulo`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `time_type` | `'hour'\|'day_of_week'\|'date_range'` | não | `'hour'` (config legada sem o campo cai aqui) | modo de avaliação |
| `hour_start` / `start_time` | `"HH:MM"` | não | `'09:00'` | início da janela (modo `hour`) |
| `hour_end` / `end_time` | `"HH:MM"` | não | `'18:00'` | fim da janela (modo `hour`) |
| `days_of_week` / `weekdays` | `number[]` (0=domingo) | não | – | restringe dias, em `hour` e `day_of_week` |
| `date_start` / `date_end` | `"YYYY-MM-DD"` | não | – | modo `date_range` |
| `timezone` | IANA | não | fuso da org | – |

- **Saída/handles:** `true`/`false`. `output.timezone` sempre incluído.
- **Gotchas:** janela pode cruzar meia-noite (`isWithinHourWindow`, `start > end` = janela circular).

---

### Tipo de Canal (`channel_type`)

- **Categoria:** condition
- **O que faz:** compara o canal atual (`context.channel_type`/`context.channel.type`/`context.message.channel_type`) contra `allowed_channels`, normalizando `instagram→ig`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `allowed_channels` | `string[]` | sim | `[]` | valores: `whatsapp`, `whatsapp_cloud`, `whatsapp_gupshup`, `ig` (aceita `instagram` como alias) |

- **Saída/handles:** `true`/`false`.

---

### Switch (`switch`)

- **Categoria:** condition
- **O que faz:** compara `config.field` (ou `switch_field`) contra `cases[].value`; retorna o `handle` do case casado ou `default_handle`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `field` | string | sim | – | path no contexto |
| `cases` | `{value, handle}[]` | sim | `[]` | comparação por `String(value)===String(fieldValue)` |
| `default_handle` | string | não | `'default'` | branch quando nenhum case casa |

- **Saída/handles:** dinâmico — 1 handle por case + `default_handle` (`getDynamicHandles('switch', config)`). `validator.ts` avisa case/default sem edge.

---

### Tem Tag (`has_tag`)

- **Categoria:** condition
- **O que faz:** verifica tags do contato/conversa/deal (junction tables) contra `tag_names` (resolvidos por nome, org-scoped) e/ou `tag_ids`, nos modos `any`/`all`/`none`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `scope` | `'contact'\|'conversation'\|'deal'` | não | `'contact'` | tabela: `contact_tags_crmecoup`/`conversation_tags_crmecoup`/`deal_tags_crmecoup` |
| `mode` | `'any'\|'all'\|'none'` | não | `'any'` | – |
| `tag_names` / `tag_ids` | `string[]` | sim (um dos dois) | `[]` | – |

- **Saída/handles:** `true`/`false`. Lista vazia de tags desejadas sempre retorna `false` (config incompleta).

---

### Tem Deal Aberto (`has_open_deal`)

- **Categoria:** condition
- **O que faz:** existe deal do contato com `outcome='open'` (opcionalmente filtrado por `pipeline_id`), via `idx_deals_outcome`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `pipeline_id` | uuid | não | – | restringe o pipeline |

- **Saída/handles:** `true`/`false`.

---

### É Cliente (`is_customer`)

- **Categoria:** condition
- **O que faz:** existe deal do contato com o `outcome` alvo (`won` por padrão, ou `lost`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `outcome` | `'won'\|'lost'` | não | `'won'` | – |

- **Saída/handles:** `true`/`false`.

---

### Idade do Contato (`contact_age`)

- **Categoria:** condition
- **O que faz:** só matemática sobre `contact.created_at` já presente no contexto (zero SELECT).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `operator` | `'greater_than'\|'less_than'` | não | `'greater_than'` | – |
| `amount` | number | sim | `30` | – |
| `unit` | `'minutes'\|'hours'\|'days'\|'weeks'` | não | `'days'` | – |

- **Saída/handles:** `true`/`false`.

---

### Mensagem Casa Regex (`message_matches_regex`)

- **Categoria:** condition
- **O que faz:** testa `pattern`/`flags` contra o texto de `field_path`, com guard anti-ReDoS (`safeRegexTest`: texto truncado em 5.000 chars, pattern cap 1.000 chars, só flags `i/m/s/u`, try/catch).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `pattern` | string | sim | – | – |
| `flags` | string | não | `'i'` | filtradas para `imsu` (descarta `g`/`y`) |
| `field_path` | string | não | `'message.body'` | – |

- **Saída/handles:** `true`/`false`. `output.error` honesto quando o regex é inválido (não lança).

---

### Deal na Etapa (`deal_in_stage`)

- **Categoria:** condition
- **O que faz:** busca deals do contato (opcionalmente filtrados por `pipeline_id`) e retorna o `stage_id` do 1º item de `stages[]` presente entre eles (ordem do config), ou `default_handle`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `pipeline_id` | uuid | não | – | – |
| `stages` | `{stage_id, stage_name?}[]` | sim | `[]` | – |
| `default_handle` | string | não | `'default'` | – |

- **Saída/handles:** dinâmico — 1 handle por `stage_id` + `default_handle` (`getDynamicHandles('deal_in_stage', ...)`; se o total (stages+default) ≤ 1, o dinâmico desliga e cai no fallback do card).

---

### Valor de Deals (`deal_value_threshold`)

- **Categoria:** condition
- **O que faz:** agrega (`sum`/`max`) `deals.value` do contato (opcionalmente só `outcome='open'`) e compara contra `value`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `agg` | `'sum'\|'max'` | não | `'sum'` | – |
| `operator` | enum | não | `'greater_or_equal'` | `greater_than\|less_than\|greater_or_equal\|less_or_equal\|equals` |
| `value` | string | sim | – | – |
| `only_open` | boolean | não | `false` | – |

- **Saída/handles:** `true`/`false`. `output.aggregate` exposto.

---

### Dias na Etapa (`days_in_stage`)

- **Categoria:** condition
- **O que faz:** algum deal do contato (default só `outcome='open'`) está parado há mais de N no estágio atual, usando `deals.updated_at`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `amount` | number | sim | `7` | – |
| `unit` | `'minutes'\|'hours'\|'days'` | não | `'days'` | – |
| `only_open` | boolean | não | `true` | – |

- **Saída/handles:** `true`/`false`.

---

### Dias desde o Último Deal (`days_since_last_deal`)

- **Categoria:** condition
- **O que faz:** `now() - MAX(deals.created_at)` do contato > N. Sem nenhum deal, retorna `false` (conservador).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `amount` | number | sim | `30` | – |
| `unit` | `'minutes'\|'hours'\|'days'` | não | `'days'` | – |

- **Saída/handles:** `true`/`false`.

---

### Tag Recente (`tag_added_recently`)

- **Categoria:** condition
- **O que faz:** o contato ganhou a tag `tag_name` nos últimos N (via `contact_tags_crmecoup.added_at`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `tag_name` | string | sim | – | interpolado antes do lookup |
| `amount` | number | não | `7` | – |
| `unit` | `'minutes'\|'hours'\|'days'` | não | `'days'` | – |

- **Saída/handles:** `true`/`false`. Tag inexistente na org → `false` (`reason: tag_not_found`).

---

### Quantidade de Tags (`tag_count`)

- **Categoria:** condition
- **O que faz:** `COUNT` de `contact_tags_crmecoup` do contato comparado a `count`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `operator` | enum | não | `'greater_or_equal'` | mesmos operadores de `deal_value_threshold` |
| `count` | string | sim | – | – |

- **Saída/handles:** `true`/`false`.

---

### SLA de 1ª resposta (`sla_waiting`)

- **Categoria:** condition
- **O que faz:** só matemática sobre `context.conversation` (populado pelo trigger `new_message`) — sem SELECT. `breached` só quando `first_reply_at IS NULL` e `waiting_since` excede o limite.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `amount` | number | não | `15` | – |
| `unit` | `'seconds'\|'minutes'\|'hours'\|'days'` | não | `'minutes'` | – |

- **Saída/handles:** `true`/`false`. Sem `context.conversation` → `false` (`reason: no_conversation`).

---

### Conversa Parada (`conversation_idle`)

- **Categoria:** condition
- **O que faz:** só matemática sobre `context.conversation.last_message_at`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `amount` | number | não | `24` | – |
| `unit` | `'seconds'\|'minutes'\|'hours'\|'days'` | não | `'hours'` | – |

- **Saída/handles:** `true`/`false`.

---

### Não-lida Envelhecendo (`unread_aging`)

- **Categoria:** condition
- **O que faz:** `is_read===false` OU `unread_count>0`, e `last_message_at` além do limite.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `amount` | number | não | `30` | – |
| `unit` | `'seconds'\|'minutes'\|'hours'\|'days'` | não | `'minutes'` | – |

- **Saída/handles:** `true`/`false`.

---

### Contato Recorrente (`is_returning_contact`)

- **Categoria:** condition
- **O que faz:** `COUNT` de `conversations_crmecoup` do contato (org-scoped) > `threshold`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `threshold` | number | não | `1` | – |

- **Saída/handles:** `true`/`false`.

---

### Tem Tarefa Aberta (`has_open_task`)

- **Categoria:** condition
- **O que faz:** `tasks_crmecoup` pendentes do contato (+ `crm_activities_crmecoup` tipo `task` pendente, se `include_activities`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `include_activities` | boolean | não | `false` | soma atividades tipo task |

- **Saída/handles:** `true`/`false`.

---

### Contagem de Mensagens (`message_count`)

- **Categoria:** condition
- **O que faz:** `COUNT` de mensagens não-privadas da conversa (resolvida do contexto ou por SELECT pelo contato), opcionalmente só `direction='in'` e dentro de uma janela.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `min_count` | number | não | `3` | limite mínimo |
| `only_inbound` | boolean | não | `false` | – |
| `window_minutes` | number | não | – | 0/ausente = sem janela (todo o histórico) |

- **Saída/handles:** `true`/`false`.

---

### Sequência Sem Resposta (`unanswered_streak`)

- **Categoria:** condition
- **O que faz:** conta quantas mensagens `in` consecutivas (a partir da mais recente, até 100) sem nenhuma `out` intercalada.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `min_streak` | number | não | `2` | – |

- **Saída/handles:** `true`/`false`. `output.streak` exposto.

---

### Entrega Falhando (`delivery_failing`)

- **Categoria:** condition
- **O que faz:** a última mensagem `out` não-privada da conversa está com `status='failed'`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| (nenhum) | – | – | – | – |

- **Saída/handles:** `true`/`false`.

---

### Respondeu a Template (`replied_to_template`)

- **Categoria:** condition
- **O que faz:** existe mensagem `in` depois do último `out` cujo `body` começa com `[template:` (janela `within_hours`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `within_hours` | number | não | `24` | `0` = sem limite de janela pro lookup do template |

- **Saída/handles:** `true`/`false`.
- **Gotcha (limitação registrada na Fase 107, não corrigida):** o lookup casa `body ilike '[template:%'`. O `send_template` via Cloud grava esse prefixo (`[template:${nome}]`), mas o `gupshup-template-send` grava o **texto real renderizado** do template sempre que o template tem corpo conhecido (`components_json.data`), só caindo em `[Template: nome]` como fallback quando não tem. Ou seja, em templates Gupshup com corpo conhecido (o caso comum), a mensagem enviada não casa com o padrão do lookup e a condição não reconhece esse envio como "respondeu a template".

---

### Limite de Frequência (`frequency_cap`)

- **Categoria:** condition
- **O que faz:** anti-spam — conta execuções da **própria automação** pro mesmo `contact_id` (via `trigger_data`/`context_data`/`context_snapshot`) dentro da janela; `true` quando passa de `max_runs`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `max_runs` | number | não | `1` | – |
| `window_minutes` | number | não | `1440` | 24h |

- **Saída/handles:** `true`/`false`. `output.runs_in_window` exposto. Exige `contact_id` em formato UUID válido (senão `false` honesto, sem tentar a query).

---

### Em Campanha Ativa (`in_active_campaign`)

- **Categoria:** condition
- **O que faz:** o contato tem mensagem (`messages_crmecoup.campaign_id`) associada a uma campanha em `statuses` (default `running`/`starting`/`scheduled`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `statuses` | `string[]` | não | `['running','starting','scheduled']` | valores válidos de `campaigns_crmecoup.status` |

- **Saída/handles:** `true`/`false`.

---

### Data na Lista (Feriados) (`date_blocklist`)

- **Categoria:** condition
- **O que faz:** hoje (no timezone da org) casa alguma entrada de `dates[]` (`MM-DD` = recorrente sempre; `YYYY-MM-DD` = recorrente por `MM-DD` quando `recurring=true`, ou data exata quando `false`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `dates` | `string[]` | não | `[]` | – |
| `recurring` | boolean | não | `true` | – |

- **Saída/handles:** `true`/`false`. `output.today`/`timezone` expostos.

---

### Proximidade de Data (`date_field_proximity`)

- **Categoria:** condition
- **O que faz:** compara a data de `field_path` (ex: `contact.attributes_json.aniversario`) contra hoje, dentro de ±`days`. `recurring=true` = aniversário (ignora ano, pega a ocorrência mais próxima entre ano-1/ano/ano+1).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `field_path` / `field` | string | sim | – | path no contexto |
| `days` | number | não | `7` | – |
| `recurring` | boolean | não | `false` | – |

- **Saída/handles:** `true`/`false`. Data não parseável (`YYYY-MM-DD`/`DD/MM/YYYY`/`MM-DD`/`DD/MM`) → `false`.

---

### Cargo do Responsável (`assignee_role`)

- **Categoria:** condition
- **O que faz:** `role` do `assignee_id` (conversa ou deal, via `memberships_crmecoup`) está em `roles`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `scope` | `'conversation'\|'deal'` | não | `'conversation'` | – |
| `roles` | `string[]` | não | `[]` | – |

- **Saída/handles:** `true`/`false`. Sem responsável atribuído → `false`.

---

### Carga do Responsável (`assignee_load`)

- **Categoria:** condition
- **O que faz:** `COUNT` de conversas abertas (`status != 'closed'`, `deleted_at IS NULL`) do responsável, comparado a `threshold`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `scope` | `'conversation'\|'deal'` | não | `'conversation'` | de quem pega o `assignee_id` |
| `operator` | enum | não | `'greater_than'` | `greater_equal\|less_than\|less_equal\|equals\|greater_than` |
| `threshold` | number | não | `5` | – |

- **Saída/handles:** `true`/`false`.

---

### AI Intent Detection (`ai_intent`)

- **Categoria:** condition (categoria de paleta: Inteligência Artificial)
- **O que faz:** classifica `message.body` (ou `user_message` customizado) entre `intents[]` via IA (`ai-chat-completion`, JSON forçado, temperatura 0.2). Provider resolvido por `pickActiveAIConfig` (determinístico com 2+ providers ativos).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `intents` | `{name, description}[]` | não | 4 exemplos no `defaultConfig` | sem intents configuradas, retorna `outros` sem chamar IA |
| `confidence_threshold` | number | não | `0.7` | abaixo disso vira `low_confidence` (comparação `??`, não `\|\|` — `threshold:0` é honrado) |
| `save_intent_to` / `save_confidence_to` | string | não | `detected_intent` / `intent_confidence` | nomes das variáveis gravadas |
| `provider` / `model` | string | não | – | força provider/model; sem eles usa o ativo da org |

- **Saída/handles:** dinâmico — 1 handle por `intents[].name` + `low_confidence` (se `confidence_threshold>0`) + `outros` sempre presente (`getDynamicHandles('ai_intent', ...)`).
- **Variáveis expostas:** `detected_intent` (ou nome custom), `intent_confidence` (ou nome custom).

---

### AI Agent Handoff (`ai_agent_handoff`)

- **Categoria:** condition (categoria de paleta: Inteligência Artificial)
- **O que faz:** decide o próximo "agent" por estratégia: `intent` (casa `context.variables[routing_variable]` contra `intent_routes`), `manual` (usa a variável direto como nome do agent) ou `auto` (não implementado — cai no default). Opcionalmente carrega histórico de `ai_conversation_history_crmecoup`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `handoff_strategy` | `'intent'\|'manual'\|'auto'` | não | `'intent'` | – |
| `intent_routes` | `{intent, target_agent}[]` | não | `[]` | – |
| `routing_variable` | string | não | `'detected_intent'` | de onde lê a intenção/agent |
| `default_agent` | string | não | `''` (vira branch `'default'`) | – |
| `pass_conversation_history` | boolean | não | `true` | – |
| `max_history_messages` | number | não | `10` | – |
| `save_handoff_to` | string | não | `'handoff_info'` | – |

- **Saída/handles:** dinâmico — 1 handle por `target_agent` presente em `intent_routes` + `default_agent` (se configurado) + `'default'` sempre (`getDynamicHandles('ai_agent_handoff', ...)`).
- **Variáveis expostas:** `save_handoff_to` (objeto com `from_node/to_agent/strategy/matched_route/...`), `current_agent`, `conversation_history` (se habilitado).

---

## Actions

Todas em `SIDE_EFFECT_SUBTYPES` (curto-circuitam em dry-run), exceto onde indicado.

### Conversa (`conversation`)

- **Categoria:** action — atrás da flag `conversation_node` (default OFF)
- **O que faz:** bloco composto tipo "chat": sequência de `steps[]` (`send_text` com botões opcionais, `user_input`, `delay`, `send_audio`, `send_file`) executados em ordem, com **pausa real** (mesma mecânica de `wait_*`/`ai_question`) quando um step espera resposta. Resume via `decideConversationResume` (branch por clique/timeout, `continue` pro próximo step, ou `reask` se a resposta não casou com nenhum botão nem tinha texto).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `steps` | array (máx. 20) | sim | `[]` | ver shape abaixo |
| `steps[].kind` | enum | sim | – | `send_text\|user_input\|delay\|send_audio\|send_file` |
| `steps[].text` / `.buttons` | string / `{id,title}[]` (máx. 3) | – | – | `send_text`; com botões, pausa aguardando clique |
| `steps[].question` / `.save_to` / `.invalid_response_message` | string | – | – | `user_input`; sem resposta, reenvia `invalid_response_message` (ou nada) |
| `steps[].seconds` (1-86400) | number | – | – | `delay`; ≤ ao teto in-process (30s) roda inline, senão pausa sem `awaiting_*` |
| `steps[].media_url` / `.mode` / `.filename` / `.caption` | string | – | – | `send_audio`/`send_file` (upload real no bucket `media-files`, feito pelo editor) |
| `steps[].timeout_value` / `.timeout_unit` | number / `'minutes'\|'hours'` | – | 24h | por step, clamp [1min, 168h] |

- **Saída/handles:** dinâmico — 1 handle por `button.id` de qualquer `send_text` com botões + `timeout` (se algum step espera resposta) + `default` (saída ao terminar todos os steps) — `getDynamicHandles('conversation', ...)`.
- **Variáveis expostas:** `save_to` de cada `user_input` (ou `conversation_reply` default) + `conversation_clicked_button`/`conversation_clicked_button_id`.
- **Gotchas canal:** botões nativos em `whatsapp`/`whatsapp_cloud`/`whatsapp_gupshup` (máx. 3, título truncado em 20 chars); qualquer outro canal (`ig`, desconhecido) degrada para lista numerada em texto (`renderButtonsFallbackText`). Match de clique: `interactive_id` > título normalizado > texto igual ao título > número 1-based (só degradado) > containment único. Requer contato no contexto (`contact obrigatório`) e a org com `feature_flags.conversation_node=true` (checado no próprio executor, não só na UI). `for_each` proíbe `conversation` no corpo do loop (pausa não tem estado de iteração).

---

### Enviar Mensagem (`send_message`)

- **Categoria:** action
- **O que faz:** envia texto (com interpolação `blankUnresolved`), opcionalmente com até 3 botões de resposta rápida (flag `interactive_messages`, reusa a mecânica do `conversation`). Sem botões, comportamento idêntico ao histórico (split de mensagem longa + delay entre partes).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `message_template` / `template` | string | sim (um dos dois, ou `message`) | – | – |
| `channel_id` | `'same'` ou uuid | não | `'same'` | canal a usar |
| `contact_ids` | `string[]` | não | – | destinatários explícitos (senão o contato do contexto) |
| `buttons` | `{id: '^btn_[a-z0-9]+$', text≤20}[]` (máx. 3) | não | – | **requer** `interactive_messages` ON na org; sem a flag, o executor ignora e avisa (envia texto puro) |
| `wait_for_reply` | boolean | não | `true` | com botões + contato único, pausa aguardando clique |
| `timeout_value` / `timeout_unit` | number / `'minutes'\|'hours'` | não | 24h | – |
| `split_messages` | boolean | não | `true` | forçado `false` quando há botões (payload interactive não quebra em várias mensagens) |
| `max_chars_per_message` | number (50-4096) | não | `200` | – |

- **Saída/handles:** sem botões, única. Com botões (contato único + `wait_for_reply≠false`): dinâmico — 1 handle por `button.id` + `timeout` + `default` (`getDynamicHandles('send_message', ...)`).
- **Variáveis expostas:** com botões, `raw_answer`/`clicked_button_id`/`clicked_button_text`.
- **Gotchas canal:** múltiplos contatos + botões nunca pausa (pausa é slot único) — envia e segue direto pro `default`, com warning. Canal sem suporte nativo (`ig`) degrada pra lista numerada.

---

### Enviar Mídia (`send_message_media`)

- **Categoria:** action
- **O que faz:** envia mídia (`image`/`video`/`audio`/`document`) com legenda opcional, para um ou vários contatos.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `media_url` | string | sim (ou `media`) | – | interpolado |
| `media_type` | `'image'\|'video'\|'audio'\|'document'` | não | `'image'` | – |
| `message_template` / `template` | string | não | `''` | legenda |
| `contact_ids` | `string[]` | não | – | – |

- **Saída/handles:** única.
- **Gotchas canal:** `whatsapp_cloud` usa `filename` só quando `media_type='document'`; `whatsapp_gupshup` idem + `is_voice` quando marcado voz; `ig` repassa `media_url`/`media_type` cru, sem tratamento especial de filename/voice.

---

### Enviar Template (`send_template`)

- **Categoria:** action
- **O que faz:** envia um template WhatsApp **aprovado** (primeiro toque fora da janela 24h, onde `send_message` falharia). Falha honesto se **nenhum** envio der certo (não engole erro). Suporta **2 provedores**, discriminados pelo tipo do canal: `whatsapp_cloud` (Meta oficial direto, reusa a lib da Fase 99: resolve `template_config.mapping` → `components`, valida `status='APPROVED'` fresco no banco antes de enviar) e `whatsapp_gupshup` (BSP, variáveis posicionais `{{1}}..{{N}}`, estritamente por índice). **`whatsapp` (UazAPI) não suporta este nó** (erro explícito). Desde a Fase 107, suporta também botões QUICK_REPLY do template com roteamento por clique no canvas (atrás da flag `interactive_messages`, mesma flag do `send_message`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `channel_id` | uuid | sim | – | define o provedor pelo `type` do canal |
| `template_id` | uuid/string | sim | – | Gupshup: id do template; Cloud: usado junto de `template_config` |
| `variables` | `Record<string,string>` | não | – | Gupshup, chaves `'1'..'N'` |
| `template_config` | `{template:{id}, mapping}` | sim p/ Cloud | – | Cloud: componentes + mapeamento (Fase 97/99) |
| `contact_ids` | `string[]` | não | – | – |
| `buttons` | `{id: '^btn_[a-z0-9]+$', index: number, text≤25}[]` (máx. 10) | não | – | **requer** `interactive_messages` ON na org; sem a flag, o executor ignora e avisa (template enviado sem espera de clique). `index` = posição do botão no template (Meta, máx. 10 QUICK_REPLY, texto até 25 chars; diferente do `send_message`, que é sessão/3 botões/20 chars) |
| `wait_for_reply` | boolean | não | `true` | com botões + contato único, pausa aguardando clique |
| `timeout_value` / `timeout_unit` | number / `'minutes'\|'hours'` | não | 24h | – |

```json
{ "type": "send_template", "channel_id": "...", "template_id": "...", "buttons": [{ "id": "btn_a1b2c3d4", "index": 0, "text": "Sim" }], "wait_for_reply": true }
```

- **Saída/handles:** sem botões, única (`output.provider` diferencia `whatsapp_cloud`/gupshup implícito, sem campo `provider` no path gupshup). Com botões (contato único + `wait_for_reply≠false`): dinâmico, 1 handle por `button.id` + `timeout` + `default` (`getDynamicHandles('send_template', ...)`, mesmo contrato do `send_message`).
- **Variáveis expostas:** com botões, `raw_answer`/`clicked_button_id`/`clicked_button_text`.
- **Derivação dos botões no form:** o `ActionConfigForm` deriva a lista de botões QUICK_REPLY a partir do template selecionado, não digitada à mão. Canal `whatsapp_cloud`: lê o snapshot em `template_config.template.components`. Canal `whatsapp_gupshup`: parseia `components_json` fresco do template (`extractQuickReplyButtons`); a forma legada de template Gupshup pode não ter estrutura de botões, e nesse caso a lista vem vazia (degradação graciosa, sem erro). Reconciliação (`mergeTemplateButtons`) preserva o `id` de um botão existente quando índice+texto batem com o template atual, para as edges no canvas não quebrarem ao trocar de template.
- **Gotchas canal:** disparo em massa deve usar Campanhas, não este nó (risco de timeout/rate-limit). Multi-contato: `perContext.contact` no loop Cloud é o contato daquela iteração, não o do trigger; com botões, múltiplos contatos nunca pausa (mesmo padrão do `send_message`, pausa é slot único), envia e segue direto pro `default` com warning. O id do botão viaja como o próprio payload do clique: canal Cloud injeta `btn_id` em `values.buttons[index]` (só nos índices QUICK_REPLY do spec fresco, sem tocar em `url`/`copy_code`); canal Gupshup manda `postback_texts:[{index,text:btn_id}]` no invoke do `gupshup-template-send` (o clique volta com o `btn_id` no `postbackText`, matching por id).

---

### Criar Deal (`create_deal`)

- **Categoria:** action
- **O que faz:** insere um deal para o contato do contexto. **Requer contato** (não roda sem, mensagem explicativa).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `pipeline_id` | uuid | sim | – | – |
| `stage_id` / `stage` (legado, lookup por nome) | uuid / string | sim (um dos dois) | – | – |
| `title_template` / `title` | string | não | – | interpolado |
| `value` | string/number | não | – | interpolado + convertido; erro se não-numérico |

- **Saída/handles:** única.
- **Variáveis expostas:** `last_deal_id` (reusável por `move_deal`/`assign_user`/etc. no mesmo flow).

---

### Mover Deal (`move_deal`)

- **Categoria:** action
- **O que faz:** atualiza `stage_id` (e opcionalmente `value`) de um deal, resolvido por `deal_id_field` > `context.deal.id` > `last_deal_id`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `target_stage_id` / `target_stage` (legado, lookup por nome) | uuid / string | sim | – | – |
| `deal_id_field` | string (path) | não | `'deal.id'` | – |
| `value` | string/number | não | – | – |

- **Saída/handles:** única. `output.reason` honesto quando 0 linhas afetadas (`deal_not_found`, org divergente, etc — checa rowcount, não assume sucesso).

---

### Criar/Atualizar Contato (`create_contact`)

- **Categoria:** action
- **O que faz:** único nó que **injeta contato no contexto** (upsert por `phone` ou `email`) — habilita nós seguintes que dependem de `context.contact` (`create_deal`, `add_tag`, `conversation`, etc). Telefone via `_shared/phone.ts` (fonte única, Fase 104-06a: sem 55-cego nem 9º dígito injetado).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `match_by` | `'phone'\|'email'` | não | `'phone'` | chave de upsert |
| `phone_template` / `email_template` | string | sim (a que casa `match_by`) | – | template interpolado; `{{...}}` não resolvido vira `''` |
| `name_template` | string | não | – | – |
| `attributes` | `Record<string,string>` | não | `{}` | merge em `attributes_json` |

- **Saída/handles:** única.
- **Variáveis expostas:** `last_contact_id`.

---

### Atualizar Contato (`update_contact`)

- **Categoria:** action
- **O que faz:** atualiza campos do contato do contexto. `name`/`email`/`phone`/`avatar_url` vão pra coluna direta; qualquer outro campo entra em `attributes_json` (merge).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `updates` | `Record<string,any>` | – | `{}` | forma legada (mapa direto) |
| `field_path` / `value` / `value_type` | string / any / `'static'\|'dynamic'\|'expression'` | – | – | forma do form atual; monta `updates={[field_path]:value}` |

- **Saída/handles:** única. `contact_updated:false, reason:'no_fields'` quando nada muda (não é erro).

---

### Adicionar Tag (`add_tag`)

- **Categoria:** action
- **O que faz:** upsert da tag (por `name`, cria se não existir) + upsert idempotente da relação com o alvo.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `tag_name` | string | sim | – | interpolado |
| `target_type` | `'contact'\|'deal'` | não | `'contact'` | deal usa `last_deal_id` como fallback |
| `color` | string (hex) | não | `'#6366f1'` | só no upsert da tag (não muda cor se já existir) |

- **Saída/handles:** única.

---

### Remover Tag (`remove_tag`)

- **Categoria:** action
- **O que faz:** remove a relação tag↔alvo. Tag inexistente na org = no-op honesto (não erro).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `tag_name` | string | sim | – | – |
| `target_type` | `'contact'\|'deal'` | não | `'contact'` | – |

- **Saída/handles:** única.

---

### Atribuir a Usuário (`assign_user`)

- **Categoria:** action
- **O que faz:** atribui um **deal** a um membro da org (`assignee_id`), validando membership. **Alvo "Contato" não é suportado** (`contacts_crmecoup` não tem `assignee_id` — erro explícito, não `update_custom_field` disfarçado).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `target_type` | `'deal'` (fixo na prática) | não | `'deal'` | `'contact'` lança erro honesto |
| `user_id` / `user_id_field` | uuid / string (path) | sim (um dos dois) | – | – |

- **Saída/handles:** única.

---

### Iniciar Campanha (`start_campaign`)

- **Categoria:** action
- **O que faz:** clona uma campanha-template (`campaigns_crmecoup` + `campaign_filters_crmecoup`) como `draft` e invoca `campaigns-process` (`action:'start_campaign'`) pra transicionar a clone pra `running`. Se o dispatch falhar, **apaga a campanha órfã** e falha a ação (não reporta sucesso de mentira).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `campaign_id` | uuid | sim | – | id do template a clonar |

- **Saída/handles:** única.
- **Variáveis expostas:** nenhuma; `output.campaign_id` da clone criada.

---

### Webhook HTTP (`webhook_http`)

- **Categoria:** action
- **O que faz:** POST/GET/etc. para URL externa, com proteção SSRF (`validateUrl` + `redirect:'manual'`, redirect nunca seguido — bloqueia 3xx/opaqueredirect pra IP interno). Body vazio nunca serializa o `context` inteiro (vira `'{}'`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `url` | string | sim | – | interpolado, validado contra SSRF |
| `method` | `'GET'\|'POST'\|'PUT'\|'PATCH'` | não | `'POST'` | – |
| `headers` | `Record<string,string>` | não | – | valores interpolam (habilita token dinâmico em `Authorization`) |
| `body` | string (template) | não | – | – |

- **Saída/handles:** única.
- **Variáveis expostas:** `webhook_response` (corpo da resposta, JSON ou texto).

---

### Criar Atividade (`create_activity`)

- **Categoria:** action
- **O que faz:** insere em `crm_activities_crmecoup` (call/meeting/note/task), com `due_at_template` aceitando delta relativo (`+2 hours`) ou ISO absoluto, resolvido no timezone da org.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `activity_type` | `'call'\|'meeting'\|'note'\|'task'` | não | `'task'` | – |
| `title` / `description` | string | não | `'Atividade'` (título) | interpolados |
| `due_at_template` | string | não | – | – |
| `assignee_id` | uuid | não | `deal.assignee_id` | – |

- **Saída/handles:** única.

---

### Atualizar Campo Personalizado (`update_custom_field`)

- **Categoria:** action
- **O que faz:** merge de UM campo em `attributes_json` (contact ou deal) — fetch + merge + update (sem raw SQL).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `target_type` | `'contact'\|'deal'` | não | `'contact'` | – |
| `field_name` | string | sim | – | – |
| `value` | string (template) | não | – | – |

- **Saída/handles:** única.

---

### Ganhar/Perder Negócio (`set_deal_outcome`)

- **Categoria:** action (Fase 104-05, P2-9) — replica `useDeals.ts` `setDealOutcome`
- **O que faz:** atualiza `outcome`/`closed_at`/`loss_reason_id` do deal. `lost` com `loss_reason` faz lookup por nome na org — **nunca cria** motivo novo; se a org exige motivo (`loss_reasons.is_required`) e nenhum casou, falha honesto.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `outcome` | `'won'\|'lost'\|'open'` | sim | – | – |
| `loss_reason` | string | condicional (`lost` com org exigindo motivo) | – | nome exato de um `loss_reasons_crmecoup` existente |
| `deal_id_field` | string (path) | não | resolve por `context.deal`/`last_deal_id` | – |

- **Saída/handles:** única.

---

### Adicionar Produto (`add_deal_product`)

- **Categoria:** action (Fase 104-05, P2-9)
- **O que faz:** insere linha em `deal_products_crmecoup` (lookup do produto por `sku` ou nome no catálogo `products_crmecoup`) e **recalcula `deals.value`** na mesma chamada (`computeDealTotal`, mesma fórmula de `DealProductsSection.tsx`).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `product_name` / `product_sku` | string | sim (um dos dois) | – | – |
| `quantity` | string/number | não | `1` | deve resolver > 0 |
| `unit_price` | string/number | não | preço do catálogo | aceita vírgula decimal |
| `create_if_missing` | boolean | não | `false` | `true` explícito cria o produto no catálogo se não achar |

- **Saída/handles:** única. `output.deal_value` = novo total.

---

### Remover Produto (`remove_deal_product`)

- **Categoria:** action (Fase 104-05, P2-9)
- **O que faz:** remove item(ns) do deal (por `product_id`, com fallback por nome via `ilike` se o produto sumiu do catálogo) e recalcula `deals.value`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `product_name` / `product_sku` | string | sim (um dos dois) | – | – |

- **Saída/handles:** única. `products_removed:0, reason:'no_matching_item'` quando nada casa (não é erro).

---

### Ajustes do Negócio (`set_deal_adjustments`)

- **Categoria:** action (Fase 104-05, P2-9)
- **O que faz:** define `discount`/`addition`/`freight` e recalcula `deals.value` no mesmo UPDATE.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `discount` / `addition` / `freight` | string/number | sim (ao menos 1) | – | aceita vírgula decimal; erro se não-numérico |

- **Saída/handles:** única.

---

### AI Response (`ai_chat`)

- **Categoria:** action (categoria de paleta: Inteligência Artificial)
- **O que faz:** gera resposta com IA (multi-turno, function calling via `resolve_agent_tools`). Guards antes de gerar: pula se `conversations_crmecoup.is_ai_enabled=false` (handover pra humano); pula se já existe mensagem inbound mais nova que o trigger (debounce anti-duplicata, Fase 90). Modo padrão envia automaticamente pro contato; `advanced_mode` só grava na variável (encadear com `send_message` depois).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `agent_name` | string | não | – | resolve tools herdadas via `resolve_agent_tools()` |
| `save_response_to` | string | não | `'ai_response'` | nome da variável |
| `advanced_mode` | boolean | não | `false` | `true` = não envia, só grava |
| `provider` / `model` | string | legado, ver `AI_CHAT_DEFAULT_CONFIG` | – | – |

- **Saída/handles:** única.
- **Variáveis expostas:** `save_response_to` (ou `ai_response`), `${nome}_tool_calls`. `output` também ecoa `provider`/`model` **efetivos** (o que de fato rodou, não o default da org).

---

### Knowledge Base Search (`ai_knowledge_search`)

- **Categoria:** action (categoria de paleta: Inteligência Artificial)
- **O que faz:** busca semântica via `ai-knowledge-search` (pgvector), filtrando por `embedding_model` da config ativa da org.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `query_field` | string (path ou template) | não | `'message.body'` | `{{...}}` vira template; path pontilhado resolve do contexto; resto é literal |
| `match_threshold` | number | não | `0.7` | – |
| `top_k` | number | não | `3` | – |
| `save_results_to` / `save_best_match_to` | string | não | `'knowledge_results'` / `'best_match_content'` | – |

- **Saída/handles:** única.
- **Variáveis expostas:** `save_results_to` (lista), `save_best_match_to` (texto) + `${best_match}_title`/`_similarity`/`_metadata`.

---

### AI Question (`ai_question`)

- **Categoria:** action (categoria de paleta: Inteligência Artificial)
- **O que faz:** envia uma pergunta e **pausa a execução** (`status='paused'`, snapshot completo do contexto) até `timeout_hours` (1-168h) ou resposta do contato via webhook.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `question_text` | string | não | `'Tenho uma pergunta:'` | interpolado |
| `extract_fields` | `string[]` | não | `[]` | nomes de campo que a IA deve extrair da resposta |
| `timeout_hours` (ou `timeout_minutes`, legado) | number | não | `24` | clamp [1, 168]h |

- **Saída/handles:** única (a pausa/resume não ramifica por branch — diferente de `conversation`/`send_message`).
- **Variáveis expostas:** `raw_answer` + 1 variável por item de `extract_fields`.
- **Gotchas:** `for_each` proíbe `ai_question` no corpo do loop (pausa é slot único).

---

## Delays

Delays "curtos" (≤ 30s, `WAIT_INPROCESS_MAX_MS`) rodam inline (`await` direto); acima disso, pausam via `pauseExecutionUntil` e o pg_cron `resume-paused-executions` (1×/min) retoma. Em dry-run (`context.simulate`), nunca pausam de verdade — só reportam `would_wait`.

### Esperar Tempo (`wait_time`)

- **Categoria:** delay
- **O que faz:** aguarda uma duração fixa.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `duration_value` | number | não | `5` | – |
| `duration_unit` | `'seconds'\|'minutes'\|'hours'\|'days'` | não | `'minutes'` | – |

- **Saída/handles:** única.

---

### Esperar Aleatório (`wait_random`)

- **Categoria:** delay
- **O que faz:** aguarda tempo aleatório uniforme entre `min_value` e `max_value`.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `min_value` / `max_value` (ou `min`/`max`, alias legado) | number | não | `1` / `5` | – |
| `duration_unit` | `'seconds'\|'minutes'\|'hours'\|'days'` | não | `'minutes'` | – |

- **Saída/handles:** única.

---

### Esperar até Horário (`wait_until_time`)

- **Categoria:** delay
- **O que faz:** aguarda até um horário `HH:MM` (próxima ocorrência, no timezone resolvido) ou uma data/hora legada (ISO absoluto, `+delta`, ou template).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `target_time` (ou `time`, legado) | `"HH:MM"` ou ISO/delta | sim | `'09:00'` | – |
| `target_date` | `"YYYY-MM-DD"` | não | – | só com formato `HH:MM` |
| `timezone` | IANA | não | fuso da org | vazio = resolve org > `America/Sao_Paulo` |

- **Saída/handles:** única. Alvo já no passado (só caminho legado) pula a pausa (`skipped:true`).

---

## Advanced

Nós de comportamento avançado/transversal — nem todos são `type:'action'` (ver coluna Categoria).

### Randomizador (`randomizer`)

- **Categoria:** condition (paleta: Avançado) — A/B test
- **O que faz:** sorteio ponderado entre `paths[]` (pesos não precisam somar 100 — normalizado pelo total).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `paths` | `{handle, weight}[]` | sim | `[{handle:'a',weight:50},{handle:'b',weight:50}]` | boundary de sorteio é `acc > r` (não `>=`) — path de `weight:0` nunca é escolhido |

- **Saída/handles:** dinâmico — 1 handle por `paths[].handle` (`getDynamicHandles('randomizer', ...)`; sem paths configurados, retorna `[]` e o card cai no fallback `true`/`false`).

---

### Requisição API (`api_request`)

- **Categoria:** action (paleta: Avançado) — versão estendida do `webhook_http`
- **O que faz:** HTTP com timeout, retry com backoff exponencial e `response_mapping` (JSONPath simples) pra `context.variables`. Mesma proteção SSRF (`redirect:'manual'`, sem seguir 3xx).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `url` | string | sim | – | – |
| `method` | `'GET'\|'POST'\|'PUT'\|'PATCH'\|'DELETE'` | não | `'POST'` | – |
| `headers` | `Record<string,string>` | não | `{'Content-Type':'application/json'}` | valores interpolam |
| `body` | string | não | `'{}'` (não-GET) | – |
| `response_mapping` | `Record<string,string>` | não | `{}` | `{ var_name: '$.json.path' }` |
| `retry_count` | number (0-5) | não | `2` | – |
| `timeout_ms` | number (1000-60000) | não | `10000` | – |

- **Saída/handles:** única.
- **Variáveis expostas:** 1 por chave de `response_mapping`.

---

### Operações de Campos (`field_operations`)

- **Categoria:** action (paleta: Avançado) — DSL de manipulação de variáveis/campos
- **O que faz:** lista de `operations[]` sobre `variables`/`contact`/`deal`. 5 ops **puras** (`set`, `increment`, `append`, `concat`, `delete`, via `applyPureFieldOp`) + 2 **impuras** (`phone_parse`, `date_format`, Fase 104-05). Desde a Fase 104-06, mutações em `contact`/`deal` **persistem no banco** (whitelist `name/email/phone/avatar_url` e `title/value` direto; resto em `attributes_json`, merge) — antes só existiam em memória e se perdiam no fim da execução.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `operations[].type` | enum | sim (≥1 operação) | – | `set\|increment\|append\|concat\|delete\|phone_parse\|date_format` |
| `operations[].target` | string (`root.campo...`) | sim | – | root válido: `variables`/`contact`/`deal` |
| `operations[].value` | any | condicional (não usado em `delete`) | – | interpolado se string |
| `operations[].format` | string | só `date_format` | `'DD/MM/YYYY HH:mm'` | tokens `YYYY YY MM DD HH mm ss` |
| `operations[].timezone` | IANA | só `date_format` | fuso da org | – |

- **Saída/handles:** única. `output.persisted.{contact,deal}` reporta se gravou de verdade (sempre `false` em dry-run).
- **Gotchas:** `phone_parse` grava o objeto `{e164,is_br,ddd,local,has_ninth_digit,variations}` inteiro no target (via `_shared/phone.ts`, fonte única — nunca injeta 9º dígito em número legado); telefone inválido = `applied:false`. `stage_id`/`pipeline_id`/`outcome` do deal ficam FORA de propósito (use `move_deal`/`set_deal_outcome`).

---

### JavaScript (`javascript`)

- **Categoria:** action (paleta: Avançado) — requer flag por org
- **O que faz:** roda código JS custom (`new Function`) num "sandbox" em camadas: flag `organizations_crmecoup.javascript_node_enabled` (**coluna direta, não `feature_flags` JSONB** — mecanismo diferente das outras flags deste doc); bloqueio de patterns perigosos (`constructor.constructor`, `__proto__`, `globalThis`, `import()`, `require`, `process`, `Deno`, `this`, `Reflect`, `Proxy`); sombreamento de globais (`fetch`, `Deno`, `process`, etc.); `"use strict"` como PRIMEIRA instrução (`this === undefined` em chamada sem receiver); limite de 10KB de código, timeout 100ms-10s e 100KB de output serializado.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `code` | string (máx. 10KB) | sim | exemplo no `defaultConfig` | recebe `input.{variables,contact,deal,message}` |
| `save_result_to` | string | não | `'js_result'` | – |
| `timeout_ms` | number (100-10000) | não | `5000`/`10000` (clamp) | – |

- **Saída/handles:** única.
- **Variáveis expostas:** `save_result_to` (qualquer tipo).
- **Gotchas:** limitação conhecida e documentada — timeout não é interruptivo (loop infinito síncrono trava o event loop até o Supabase matar a function); migração pra Deno Worker isolado é fast-follow.

---

### Loop (Para Cada) (`for_each`)

- **Categoria:** action (paleta: Avançado, Fase 104-05, P2-7)
- **O que faz:** itera um array (`source`, aceita `{{variables.lista}}` ou path cru; string tenta `JSON.parse`) disparando o ramo `loop` por item, com `item_variable`/`index_variable` gravados em `context.variables` a cada volta. Teto duro `max_iterations` (clamp ≤ 100; em dry-run, cap adicional de 3 pra não inflar `node_executions`). `branchPath` fresco por iteração (não conta como back-edge pro guard de ciclo).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `source` | string (path/template) | sim | – | não resolver pra array = erro honesto |
| `item_variable` / `index_variable` | string | não | `'item'` / `'index'` | – |
| `max_iterations` | number (1-100) | não | `100` | – |

- **Saída/handles:** fixo — `loop` (corpo do laço) + `done` (após a última iteração), sempre presentes (`getDynamicHandles('for_each', ...)` não depende de config).
- **Variáveis expostas:** `item_variable` (qualquer tipo), `index_variable` (número).
- **Gotchas:** **proibido no corpo do loop**: `wait_time`/`wait_random`/`wait_until_time`, `ai_question`, `conversation`, outro `for_each` aninhado, e `send_message` com botões aguardando resposta (pausa não tem estado de iteração) — bloqueado tanto no `validator.ts` (estático) quanto em runtime (`isForbiddenInLoopBody`, guard espelhado). `stop` dentro do corpo propaga e interrompe o loop inteiro (`stopped:true`).

---

## Utility

### Nota (`note`)

- **Categoria:** utility
- **O que faz:** comentário/documentação — não faz nada em runtime além de logar o texto.

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `text` (ou `content`, alias) | string | não | `''` | – |

- **Saída/handles:** terminal — o `validator.ts` não avisa "sem saída" (é informativo por natureza).

---

### Parar (`stop`)

- **Categoria:** utility
- **O que faz:** finaliza a execução com `status='completed'` (não `'failed'`) via `stop_propagation:true`. Dentro de um `for_each`, interrompe o loop inteiro (não só a iteração atual).

| campo | tipo | required | default | descrição |
|---|---|---|---|---|
| `reason` (ou `description`, alias) | string | não | – | – |

- **Saída/handles:** terminal.
