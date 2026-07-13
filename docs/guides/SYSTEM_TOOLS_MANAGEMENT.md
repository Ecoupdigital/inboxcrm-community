# System Tools Management — Guia Operacional

> **Audience**: super_admin EcoUp.
> **UI**: `/admin/ai-tools/manage` (fase 48).
> **Auditoria**: `/admin/ai-tools/audit-log` (fase 47-03).

Este guia explica como gerenciar as system tools globais (aquelas com `org_id IS NULL`
em `ai_tools_crmecoup`) que ficam disponiveis para todos os AI agents de todas as
orgs. Para a arquitetura tecnica e fluxo de resolucao, ver
[AI_TOOLS_GLOBAL.md](../architecture/AI_TOOLS_GLOBAL.md).

---

## Quando criar uma system tool nova vs custom HTTP tool

| Use case | Decisao |
|----------|---------|
| Logica precisa acessar tabelas internas (deals, contacts, conversations, etc) | System tool com handler em `ai-function-executor` |
| Apenas chama API externa (ViaCEP, weather, BrasilAPI) | Custom HTTP tool em `custom_ai_tools_crmecoup` |
| Disponivel pra todas orgs sem duplicar config | System tool |
| Apenas pra org especifica | Custom tool (ja scoped por `org_id`) |
| Logica sensivel/com side effects (cobrancas, deletes) | System tool com permission gates no handler |

---

## Fluxo recomendado pra adicionar tool nova

A ordem importa: criar tool via UI antes do handler existir = AI vai chamar e
receber erro 500 em runtime.

1. **Decidir name** — snake_case, unico, descritivo. Ex: `get_invoice_status`,
   `cancel_subscription`, `send_appointment_reminder`.
2. **Escrever JSON Schema dos parametros** num doc de planejamento (ou direto
   num PLAN.md da fase). Validar mentalmente quais campos sao obrigatorios.
3. **Implementar handler** em `supabase/functions/ai-function-executor/index.ts`
   adicionando um branch `else if (function_name === 'nova_tool') { ... }`.
4. **Deploy edge function**:
   ```bash
   SUPABASE_ACCESS_TOKEN=<token> npx supabase functions deploy \
     ai-function-executor --project-ref YOUR_PROJECT_REF
   ```
5. **So agora**: criar tool via UI em `/admin/ai-tools/manage` -> "Nova tool global".
6. Verificar `HandlerStatusBadge` mostra **"handler implementado"** (verde).
7. **Testar via Test Automation dialog** ou criar conversa AI real com agent que
   tem essa tool em `enabled_tools`.

### Fluxo alternativo: custom HTTP tool

Pra tool que so chama API externa, pula passos 3 e 4 e cria row em
`custom_ai_tools_crmecoup` via UI `/app/ai-tools` (aba "Custom Tools"). O
`ai-function-executor` faz UNION com custom tools desde fase 43-01.

---

## Editar tool existente

Click "editar" na row da tabela em `/admin/ai-tools/manage` ou via deep link a
partir do audit log:

- **Sheet abre em mode edit** pre-preenchido com `name`, `description`,
  `category`, `parameters_schema`, `is_active`.
- **Name fica disabled** — renaming quebra dispatch hardcoded em
  `ai-function-executor` (handlers ficam orfaos, automacoes usando o nome antigo
  quebram silenciosamente).
- **Description e parameters_schema** podem ser editados livremente. UPDATE no
  banco dispara trigger 46-03 que captura snapshot `before/after`.
- **Category** pode ser editada (afeta apenas UX, nao runtime).

Pra customizar uma tool global apenas para uma org especifica (sem alterar a
global), usar **overrides per-org** em `/app/ai-tools` aba "System Tools"
(fase 47).

---

## Toggle `is_active` (soft disable)

Em vez de deletar uma tool (que perde historico e quebra audit log), usar o
Switch na coluna "status" da tabela:

- `is_active=true` (verde, "ativa"): tool aparece em `resolve_agent_tools()` pra
  todas as orgs.
- `is_active=false` (cinza, "inativa"): tool some de todas as orgs. Historico
  (`execution_count`, audit log) preservado. AI agents nao recebem mais essa
  tool na lista de function calling.

UPDATE inline via Switch. Trigger 46-03 audita a mudanca com snapshot completo.

---

## O que NAO fazer

| Acao | Por que evitar |
|------|----------------|
| Criar tool via UI **antes** do handler existir | AI invoca em runtime, recebe `Tool nao implementada` em loop, conversa quebra. |
| Renomear tool existente | Handlers ficam orfaos. Automacoes usando o nome antigo retornam erro. |
| Delete real (via SQL) | Historico em `ai_function_calls_crmecoup` fica orfao. Audit log perde contexto. **Use toggle is_active=false.** |
| Editar `parameters_schema` em prod sem testar | AI pode passar params que o handler nao aceita. Sempre testar via Test Automation. |
| Criar duas tools com mesmo `name` | UI bloqueia via unique constraint, mas inserts SQL diretos podem driftar. Confiar no constraint. |

---

## Auditoria

Toda mudanca em `ai_tools_crmecoup` (INSERT / UPDATE / DELETE) grava entry em
`ai_tools_change_log_crmecoup` via trigger `trg_ai_tools_audit` (fase 46-03):

| Coluna | Descricao |
|--------|-----------|
| `change_type` | `insert` / `update` / `delete` |
| `old_value` | Snapshot JSONB do estado anterior (NULL em INSERT) |
| `new_value` | Snapshot JSONB do estado novo (NULL em DELETE) |
| `changed_by` | UUID do super_admin que fez a mudanca (auth.uid()) |
| `changed_at` | Timestamp com timezone |
| `tool_name` | Denormalizado pra busca rapida |

**Retencao**: 90 dias. Purga automatica via pg_cron `purge_ai_tools_audit_old`
(mensal).

**Visualizar**: `/admin/ai-tools/audit-log` (UI fase 47-03, super_admin only).
Filtros: action type, tool_name, intervalo de datas. Diff JSON side-by-side
disponivel ao clicar numa row.

**Deep link audit -> edit**: na pagina de audit log, click numa row com
`change_type=insert/update` -> link "editar tool" abre
`/admin/ai-tools/manage?edit={tool_id}` ja em mode edit pre-preenchido
(fase 48-03).

---

## Overrides per-org

Mesmo apos criar tool global, orgs podem customizar via `/app/ai-tools` aba
"System Tools" (fase 47):

- **Override description**: org tem contexto de negocio especifico. Ex: descrever
  `search_knowledge_base` como "Busca docs internos da empresa X" em vez do
  texto generico.
- **Override parameters_schema**: org quer campo obrigatorio que na global e
  opcional, ou ranges mais restritos.
- **Disable per-org**: org nao quer essa tool por politica interna (ex: org X
  desativa `javascript` pra automacoes).

Override per-org **nao afeta a tool global** — afeta apenas o `resolve` em
runtime via `resolve_agent_tools()` com `LEFT JOIN + COALESCE`. Outras orgs
continuam vendo a versao global intacta.

A tabela `ai_tools_crmecoup` em `/admin/ai-tools/manage` mostra na coluna
"overrides" quantas orgs tem override ativo pra cada tool (badge amber se >0).

---

## Troubleshooting

### "Tool nao implementada: foo_bar" em runtime

A tool foi criada no DB mas o handler nao existe em `ai-function-executor`.
Verificar:

1. `/admin/ai-tools/manage` -> badge da tool. Se "sem handler" (amber), o
   handler nunca foi escrito.
2. Adicionar branch em `ai-function-executor/index.ts` (passos 3-4 acima) e
   redeploy.

### Tool nao aparece pro AI agent

Possiveis causas:

1. `is_active=false` na tool global -> ativar via Switch.
2. `enabled_tools[]` do agent nao contem o name da tool. Editar agent em
   `/app/ai-hub`.
3. Override per-org com `is_disabled=true` pra org do agent. Verificar
   `/app/ai-tools` aba "System Tools".
4. Cache do `resolve_agent_tools` — geralmente nao tem, mas reset da conversa
   forca re-fetch.

### Mudanca nao aparece no audit log

Verificar:

1. Trigger `trg_ai_tools_audit` ativa em `ai_tools_crmecoup`:
   ```sql
   SELECT tgname, tgenabled FROM pg_trigger
   WHERE tgrelid = 'ai_tools_crmecoup'::regclass;
   ```
2. Mudanca foi via UI (gera audit) ou via SQL com `SECURITY DEFINER` desabilitado.
   Updates feitos pelo proprio trigger nao auto-recursam.
3. Purga 90d ja rodou — buscar dentro do range.

---

## Referencias

- **Arquitetura**: [AI_TOOLS_GLOBAL.md](../architecture/AI_TOOLS_GLOBAL.md)
- **Setup AI agents**: [AI_SETUP_GUIDE.md](../setup/AI_SETUP_GUIDE.md)
- **Fase 48 PHASE**: `.plano/fases/48-ui-superadmin-system-tools/PHASE.md`
- **Fase 47 PHASE** (overrides + audit viewer): `.plano/fases/47-ui-overrides-audit-viewer/PHASE.md`
- **Migration global tools (43-02)**: `supabase/migrations/20260514000000_ai_tools_global.sql`
- **Migration overrides (46-02)**: `supabase/migrations/20260520000000_ai_tool_org_overrides.sql`
- **Migration audit log (46-03)**: `supabase/migrations/20260521000000_ai_tools_audit_log.sql`
