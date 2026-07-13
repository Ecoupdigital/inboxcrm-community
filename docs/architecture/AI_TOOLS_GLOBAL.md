# AI Tools Architecture (post-fase-43)

Documento de referencia para a hierarquia de storage e fluxo de resolucao de tools de IA no sistema.
Atualizado em fase 46 (override mechanism + audit log).

---

## Hierarquia de storage (3 tabelas)

```
ai_tools_crmecoup            -- system tools (global e per-org)
  org_id IS NULL             -- tool global: vale pra todas as orgs
  org_id = <uuid>            -- tool system per-org (legacy, nao criar novas)

custom_ai_tools_crmecoup     -- custom tools criadas por admins de org
  org_id = <uuid> sempre     -- sempre per-org, sem global

ai_tool_org_overrides_crmecoup  -- overrides per-org de tools globais (fase 46-02)
  org_id + tool_name (UNIQUE)   -- substitui description ou parameters_schema
                                -- ou desativa a tool pra aquela org
```

### Regras de criacao

| Tipo | Onde inserir | org_id |
|------|-------------|--------|
| Nova system tool global | `ai_tools_crmecoup` | `NULL` |
| Custom tool de uma org | `custom_ai_tools_crmecoup` | ID da org |
| Override de global pra uma org | `ai_tool_org_overrides_crmecoup` | ID da org |

**Nunca** criar system tools novas com `org_id` preenchido -- a fase 43-02 normalizou
todas para globais. Tools per-org existentes sao legacy.

---

## Fluxo de resolucao (`resolve_agent_tools`)

Assinatura:
```sql
resolve_agent_tools(
  p_org_id        uuid,
  p_agent_name    text,
  p_enabled_tools text[] DEFAULT NULL
) RETURNS TABLE(tool_name, tool_description, tool_parameters_schema, tool_category, source_agent, is_custom)
```

Ordem de execucao:

1. Busca `enabled_tools[]` do agente em `ai_agents_crmecoup`.
2. Se `p_enabled_tools` passado, substitui o array do agente.
3. **System tools** (globais + per-org):
   - `LEFT JOIN ai_tool_org_overrides_crmecoup` pelo par `(org_id, tool_name)`.
   - `COALESCE(override.description_override, tool.description)` -- override ganha se existir.
   - `COALESCE(override.parameters_schema_override, tool.parameters_schema)`.
   - Filtra `is_disabled = true` -- tool some do resultado dessa org.
4. **Custom tools** per-org (sem override -- customizacao ja e per-org).
5. **Tools herdadas** de secondary agents via `ai_agent_inheritance_crmecoup` -- mesma logica de override.

Resultado: lista deduplicada por `tool_name` (sem garantia de DISTINCT -- agente responsavel por filtrar).

---

## RLS por tabela

### `ai_tools_crmecoup`

| Operacao | Quem pode |
|----------|-----------|
| SELECT (global, org_id NULL) | Qualquer membro autenticado |
| SELECT (per-org) | Membros da propria org |
| INSERT/UPDATE/DELETE (global) | Somente super_admin |
| INSERT/UPDATE/DELETE (per-org) | Owner, Administrator da org |

Politicas relevantes (migration `20260514000000_ai_tools_global.sql`):
- `"Users can view org or global tools"` -- SELECT permissiva
- `"Admins cannot modify global tools"` -- RESTRICTIVE bloqueia org admins em globais

### `custom_ai_tools_crmecoup`

| Operacao | Quem pode |
|----------|-----------|
| SELECT | Membros da propria org |
| INSERT/UPDATE/DELETE | Owner, Administrator da org |

### `ai_tool_org_overrides_crmecoup` (fase 46-02)

| Operacao | Quem pode |
|----------|-----------|
| SELECT | Membros da propria org |
| INSERT/UPDATE/DELETE | Owner, Administrator da org ou super_admin |

### `ai_tools_change_log_crmecoup` (fase 46-03)

| Operacao | Quem pode |
|----------|-----------|
| SELECT | Somente super_admin |
| INSERT/UPDATE/DELETE | Ninguem diretamente (somente via trigger SECURITY DEFINER) |

---

## Como adicionar uma nova system tool global

A partir da fase 48 ha duas rotas equivalentes: via UI (recomendada) ou via SQL direto.

### Rota 1 (recomendada): UI super_admin

Acessar `/admin/ai-tools/manage` (so super_admin via SuperAdminRoute).

1. Click "Nova tool global" -> abre Sheet (drawer lateral) com form RHF + Zod.
2. Preencher: `name` (snake_case unico), `category`, `description` (10-500 chars),
   `parameters_schema_text` (JSON Schema, raiz `{type:"object"}`), `is_active`.
3. `HandlerStatusBadge` atualiza ao vivo conforme digita o name (verde implementado,
   azul custom disponivel, amber sem handler — nao bloqueia save).
4. Click "Criar tool global" -> INSERT em `ai_tools_crmecoup` com `org_id=NULL` +
   `is_system_tool=true`. Trigger `trg_ai_tools_audit` (fase 46-03) audita.
5. Toast confirma + row aparece na tabela.

Editar tool existente: click "editar" na row -> Sheet em mode edit. `name` fica
disabled (renaming quebra dispatch hardcoded do `ai-function-executor`).
Toggle `is_active` direto na coluna status da tabela (Switch).

### Rota 2 (legacy): SQL direto

```sql
INSERT INTO ai_tools_crmecoup (
  org_id, name, description, parameters_schema,
  is_system_tool, is_active, category
) VALUES (
  NULL,                -- global
  'nome_da_tool',
  'Descricao...',
  '{"type":"object","properties":{...},"required":[]}'::jsonb,
  true,
  true,
  'categoria'
);
```

Em qualquer rota, o trigger `trg_ai_tools_audit` registra o INSERT em
`ai_tools_change_log_crmecoup` automaticamente. A tool fica disponivel para todas
as orgs imediatamente na proxima chamada de `resolve_agent_tools`.

Para habilitar a tool em um agente, adicionar o nome ao array `enabled_tools` do
agente (ou deixar `enabled_tools = NULL` para receber todas).

---

## Lifecycle: criar uma system tool nova (end-to-end)

Criar a row e so o primeiro passo. Pra tool funcionar em runtime, o handler precisa
existir no edge function `ai-function-executor`.

### Passo 1: UI super_admin (`/admin/ai-tools/manage`)

- Cria row em `ai_tools_crmecoup` com `org_id=NULL`, `is_system_tool=true`.
- Trigger `log_ai_tools_change` audita automaticamente.
- Tool aparece em `resolve_agent_tools()` para todas as orgs (sujeito a overrides).

### Passo 2: Handler em edge function (manual)

`ai-function-executor/index.ts` usa dispatch hardcoded por `function_name`
(if/else chain). Pra tool nova funcionar:

```typescript
else if (function_name === 'nova_tool') {
  // logica que acessa Supabase, faz query, retorna resultado
  result = { ok: true, ... };
}
```

Senao em runtime retorna `Tool nao implementada: nova_tool`. A UI alerta isso via
`HandlerStatusBadge` mostrando "sem handler" (amber) quando o user digita um name
desconhecido.

### Passo 3: Deploy edge function

```bash
SUPABASE_ACCESS_TOKEN=<token> npx supabase functions deploy ai-function-executor \
  --project-ref YOUR_PROJECT_REF
```

### Alternativa: custom HTTP tool

Em vez de modificar edge function, criar row em `custom_ai_tools_crmecoup`
apontando pra endpoint HTTP externo (padrao ViaCEP / Open-Meteo). Ver fase 43-01
(UNION em `ai-function-executor`). Quando custom tool com mesmo `name` existe,
`HandlerStatusBadge` mostra "custom tool disponivel" (azul).

### Handlers implementados hoje (extraido de `ai-function-executor/index.ts`)

- **CRM**: `get_contact_info`, `create_contact`, `update_contact`, `create_deal`,
  `update_deal_stage`, `get_deal_info`, `add_tag`, `remove_tag`, `get_pipeline_stages`
- **Communication**: `send_message`, `send_template`
- **Scheduling**: `check_availability`, `schedule_meeting`, `cancel_meeting`
- **Handover**: `request_human_agent`, `request_human_handoff`
- **Automation**: `trigger_automation`
- **Knowledge**: `search_knowledge_base`
- **Logging**: `log_interaction`

Total: 19 handlers nativos. A lista canonica esta em
`src/lib/aiTools/globalTools.ts` (`IMPLEMENTED_HANDLERS` Set), usada pelo
`HandlerStatusBadge` na UI.

### Guia operacional completo

Ver [docs/guides/SYSTEM_TOOLS_MANAGEMENT.md](../guides/SYSTEM_TOOLS_MANAGEMENT.md).

---

## Como customizar uma tool global per-org (override)

Casos de uso:
- Org quer description diferente para o contexto de negocio dela.
- Org quer parameters_schema mais restrito (ex: campo obrigatorio que na global e opcional).
- Org quer desativar uma tool especifica sem afetar outras orgs.

### Inserir override de description

```sql
INSERT INTO ai_tool_org_overrides_crmecoup
  (org_id, tool_name, description_override, reason)
VALUES
  ('<org-uuid>', 'search_knowledge_base',
   'Busca documentos internos da empresa X. Use quando o usuario perguntar sobre produtos ou politicas.',
   'Customizacao de contexto da empresa X');
```

### Inserir override de schema

```sql
INSERT INTO ai_tool_org_overrides_crmecoup
  (org_id, tool_name, parameters_schema_override, reason)
VALUES
  ('<org-uuid>', 'create_deal',
   '{"type":"object","properties":{"title":{"type":"string"},"value":{"type":"number"}},"required":["title","value"]}'::jsonb,
   'Org X exige campo value obrigatorio');
```

### Desativar uma tool para uma org

```sql
INSERT INTO ai_tool_org_overrides_crmecoup
  (org_id, tool_name, is_disabled, reason)
VALUES
  ('<org-uuid>', 'javascript',
   true,
   'Org X nao usa execucao de JS por politica interna');
```

### Remover override (volta ao global)

```sql
DELETE FROM ai_tool_org_overrides_crmecoup
WHERE org_id = '<org-uuid>' AND tool_name = 'nome_da_tool';
```

---

## Audit log

Toda mudanca em `ai_tools_crmecoup` (INSERT/UPDATE/DELETE) gera um registro
em `ai_tools_change_log_crmecoup` via trigger `trg_ai_tools_audit`.

Retencao: 90 dias. Purga mensal via `cron.job` `purge-ai-tools-change-log`.

Consultar audit log (somente super_admin):
```sql
SELECT
  tool_name,
  change_type,
  changed_by,
  changed_at,
  old_value -> 'description'  AS old_desc,
  new_value -> 'description'  AS new_desc
FROM ai_tools_change_log_crmecoup
WHERE tool_name = 'search_knowledge_base'
ORDER BY changed_at DESC
LIMIT 20;
```

---

## Custom Tools — Output Contract (fase 49)

System tools (`ai_tools_crmecoup`) cobrem o catalogo global de funcoes que a IA
chama. Para casos em que cada org precisa de uma tool customizada com workflow
proprio, a plataforma tem **custom tools** (`custom_ai_tools_crmecoup`) — uma
tool e uma sequencia de steps (http_request, transform, query_database, etc)
montados visualmente no `/app/ai-tools/builder`.

A partir da fase 49, custom tools podem definir um **contrato de output**:

- `output_schema JSONB`: shape esperado do retorno (JSON Schema simplificado).
- `output_template JSONB`: template com `{{step_X_output.field}}` que monta o
  payload final a partir dos outputs dos steps.

O backend `custom-tool-executor`:

1. Aplica `interpolateConfig(output_template, context)` se template definido
   e nao-vazio. Senao, retorna ultimo stepResult cru (legacy).
2. Valida o resultado contra `output_schema` se schema for nao-trivial
   (tem `properties`, `required` ou `items`).
3. Schema mismatch retorna HTTP 400 com `code: 'OUTPUT_VALIDATION_FAILED'` +
   `details: [{path, message}, ...]`.

Tools sem template seguem comportamento legacy — zero migracao de dados.

Subset suportado pelo validator (`supabase/functions/_shared/json-schema-validator.ts`):

- `type`, `required`, `properties`, `items`.
- NAO cobre `oneOf`, `anyOf`, `format`, `pattern`, `enum`.

Detalhes operacionais completos: [../guides/CUSTOM_TOOLS_OUTPUT_BUILDER.md](../guides/CUSTOM_TOOLS_OUTPUT_BUILDER.md).

---

## Historico de mudancas

| Fase | Data | Mudanca |
|------|------|---------|
| 43-02 | 2026-05-13 | Introducao de system tools globais (org_id NULL). Migration `20260514000000_ai_tools_global.sql`. Existentes per-org promovidas e duplicatas deletadas. |
| 46-02 | 2026-05-20 | Override mechanism preventivo. Tabela `ai_tool_org_overrides_crmecoup`. Patch em `resolve_agent_tools` com LEFT JOIN + COALESCE + filtro is_disabled. |
| 46-03 | 2026-05-21 | Audit log `ai_tools_change_log_crmecoup`. Trigger SECURITY DEFINER. Purga 90d via pg_cron. |
| 47    | 2026-05-13 | UI per-org overrides + audit viewer (`/admin/ai-tools/audit-log`). |
| 48    | 2026-05-13 | UI super_admin manage (`/admin/ai-tools/manage`) — CRUD + toggle is_active + handler status preview + deep link audit -> edit. Lifecycle documentado. |
| 49    | 2026-05-13 | Output Builder para custom tools — `output_schema` + `output_template` + validacao runtime em `custom-tool-executor`. Editor visual (`OutputSchemaEditor` + `OutputMappingBuilder` + `OutputPreview`) + 3 templates seed (ViaCEP, weather, passthrough). Guia operacional: [CUSTOM_TOOLS_OUTPUT_BUILDER.md](../guides/CUSTOM_TOOLS_OUTPUT_BUILDER.md). |

---

## Decisao de arquitetura registrada (fase 46)

**Contexto**: backup point-in-time nao estava disponivel quando a fase 46 foi executada,
impedindo auditoria de drift real pré-fase-43.

**Decisao**: Implementar Opcao A (override mechanism) PREVENTIVAMENTE, em vez de esperar
confirmacao de drift. Motivo: custo de implementar depois de encontrar drift breaking em
producao supera o custo de ter a tabela vazia por mais tempo.

**Se backup for recuperado**: rodar `scripts/audit-46/inspect-tools-drift.sql` para
identificar orgs com drift schema-breaking e popular `ai_tool_org_overrides_crmecoup`
via backfill.
