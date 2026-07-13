# 🚀 Deploy do Sistema de Automações

## Problema Identificado

Quando você clica em "Disparar" a automação, ela fica **pendente** porque o sistema original foi projetado com duas partes:

1. **trigger_automation** (SQL) - Cria execução com status `pending` e envia notificação via `pg_notify`
2. **automation-worker** (Edge Function) - Escuta `pg_notify` e processa a fila

Como o **worker não está deployado**, as execuções ficam pendentes para sempre.

## Solução Implementada

Modifiquei o `ManualTriggerDialog` para chamar o **automation-executor diretamente**, sem depender do worker. Agora quando você clica em "Disparar", a automação executa imediatamente.

---

## 📋 Checklist de Deploy

### 1️⃣ Migrations SQL (OBRIGATÓRIO)

Execute estas migrations no Supabase SQL Editor:

```bash
# Ordem de execução:
1. supabase/migrations/20250118000000_automation_system.sql
2. supabase/migrations/20250118000001_automation_triggers.sql
```

**O que fazem:**
- Criam as tabelas: `automations_crmecoup`, `automation_nodes_crmecoup`, `automation_edges_crmecoup`, `automation_executions_crmecoup`, `automation_node_executions_crmecoup`
- Criam funções: `trigger_automation`, `increment_automation_stats`
- Criam triggers automáticos para: nova mensagem, novo deal, tag adicionada, etc.

---

### 2️⃣ Edge Function: automation-executor (OBRIGATÓRIO)

Esta é a **única Edge Function obrigatória** para o manual trigger funcionar.

**Como fazer deploy:**

```bash
# Via Supabase CLI
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow
supabase functions deploy automation-executor
```

**Ou via Dashboard Supabase:**
1. Vá em **Edge Functions** → **New Function**
2. Nome: `automation-executor`
3. Cole o código de: `supabase/functions/automation-executor/index.ts`
4. Deploy

**O que faz:**
- Recebe: `{ automation_id, trigger_data, context }`
- Busca a automação e seus nodes/edges
- Cria registro de execução
- Executa todos os nodes sequencialmente
- **Envia mensagens reais** via `uazapi-send` (WhatsApp) ou `instagram-send` (Instagram)
- Cria deals, tags, atualiza contatos, etc.
- Atualiza status da execução (completed/failed)
- Retorna logs e estatísticas

**⚠️ Dependências:**
- `uazapi-send` e/ou `instagram-send` devem estar deployadas para envio de mensagens funcionar

---

### 3️⃣ Edge Function: automation-worker (OPCIONAL - Para Triggers Automáticos)

⚠️ **Você NÃO precisa disso agora** se quiser apenas testar manualmente.

Mas se quiser que automações disparem automaticamente (ex: quando receber uma mensagem), você precisa deployar:

```bash
supabase functions deploy automation-worker
```

**O que faz:**
- Escuta notificações `pg_notify` do banco
- Processa fila de execuções pendentes
- Chama automation-executor para cada item da fila

**Configuração adicional:**
- Precisa de um **cron job** ou processo rodando continuamente
- Alternativa: Use **Supabase Realtime** para escutar mudanças

---

### 4️⃣ Edge Function: automation-webhook (OPCIONAL - Para Webhooks Externos)

Se você quiser disparar automações via webhook externo:

```bash
supabase functions deploy automation-webhook
```

**Endpoint:** `POST /automation-webhook/:webhook_id`

---

### 5️⃣ Edge Function: automation-cron (OPCIONAL - Para Automações Agendadas)

Se você tiver automações com trigger "scheduled":

```bash
supabase functions deploy automation-cron
```

**Configuração:** Precisa de um cron job chamando esta função a cada minuto.

---

## ✅ Como Testar o Deploy

### Teste 1: Verificar Migrations

```sql
-- No Supabase SQL Editor, execute:

-- 1. Verificar se tabelas existem
SELECT table_name
FROM information_schema.tables
WHERE table_name LIKE '%automation%';

-- 2. Verificar se função existe
SELECT proname
FROM pg_proc
WHERE proname = 'trigger_automation';

-- 3. Verificar triggers
SELECT tgname
FROM pg_trigger
WHERE tgname LIKE 'automation%';
```

**Resultado esperado:**
- 5 tabelas (automations, nodes, edges, executions, node_executions)
- Função `trigger_automation` encontrada
- Vários triggers (automation_trigger_new_message, etc)

---

### Teste 2: Testar automation-executor

**Via interface do sistema:**

1. Abra uma automação no editor
2. Clique no botão **"Disparar"** (ícone de raio ⚡)
3. No dialog que abrir, ajuste os dados JSON se necessário:

```json
// Trigger Data
{
  "message_id": "manual-test",
  "body": "Teste manual de automação",
  "timestamp": "2025-01-18T10:00:00Z"
}

// Context Data
{
  "contact": {
    "id": "test-contact",
    "name": "Contato de Teste",
    "phone": "+5511999999999"
  },
  "message": {
    "body": "Teste manual de automação",
    "direction": "in"
  }
}
```

4. Clique em **"Disparar Agora"**
5. Se tudo estiver OK, você verá:
   - ✅ Toast: "Automação executada! X nodes executados"
   - Troque para a aba **"Logs de Execução"** e veja a execução

**Via SQL direto:**

```sql
-- Chamar Edge Function via SQL
SELECT * FROM automation_executions_crmecoup
WHERE automation_id = 'SEU_AUTOMATION_ID'
ORDER BY started_at DESC
LIMIT 1;
```

---

### Teste 3: Verificar Logs

```sql
-- Ver últimas execuções
SELECT
  ae.id,
  ae.status,
  ae.completed_nodes,
  ae.failed_nodes,
  ae.started_at,
  ae.completed_at,
  a.name as automation_name
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
ORDER BY ae.started_at DESC
LIMIT 10;

-- Ver logs detalhados de uma execução
SELECT *
FROM automation_node_executions_crmecoup
WHERE execution_id = 'EXECUTION_ID_AQUI'
ORDER BY executed_at;
```

---

## 🐛 Troubleshooting

### Problema: "Automation is not active"

**Solução:**
```sql
UPDATE automations_crmecoup
SET is_active = true
WHERE id = 'SEU_AUTOMATION_ID';
```

### Problema: "Failed to invoke function"

**Causas possíveis:**
1. Edge Function não está deployada
2. SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY não configurados
3. RLS bloqueando acesso

**Solução:**
- Verifique deploy: Supabase Dashboard → Edge Functions
- Verifique env vars nas configurações da função
- Verifique RLS nas tabelas automation_*

### Problema: Execução fica "running" e não completa

**Causa:** Algum node está travando (ex: esperando resposta de API externa)

**Solução:**
```sql
-- Ver qual node está travando
SELECT *
FROM automation_node_executions_crmecoup
WHERE execution_id = 'EXECUTION_ID'
AND status = 'running';

-- Forçar fail
UPDATE automation_executions_crmecoup
SET status = 'failed', completed_at = NOW()
WHERE id = 'EXECUTION_ID';
```

### Problema: "No trigger node found"

**Causa:** Automação foi criada sem um node trigger

**Solução:** Adicione um trigger node no canvas (receber mensagem, novo deal, etc)

---

## 📊 Estrutura de Dados

### Automation Execution

```typescript
{
  id: string;
  automation_id: string;
  org_id: string;
  trigger_data: object;      // Dados do evento que disparou
  context_data: object;       // Contexto completo (contact, message, etc)
  status: 'pending' | 'running' | 'completed' | 'failed';
  total_nodes: number;
  completed_nodes: number;
  failed_nodes: number;
  skipped_nodes: number;
  started_at: timestamp;
  completed_at: timestamp;
  error_message?: string;
}
```

### Node Execution

```typescript
{
  id: string;
  execution_id: string;
  node_id: string;
  node_type: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  input_data: object;
  output_data: object;
  error_message?: string;
  executed_at: timestamp;
  duration_ms: number;
}
```

---

## 🎯 Próximos Passos

1. ✅ **Deploy automation-executor** (obrigatório)
2. ✅ **Testar manual trigger** via interface
3. ⏳ **Deploy automation-worker** (quando quiser triggers automáticos)
4. ⏳ **Configurar cron/realtime** para worker
5. ⏳ **Deploy webhook/cron functions** (se precisar)

---

## 📝 Notas Importantes

- O **manual trigger** funciona sem o worker
- Triggers **automáticos** (ex: nova mensagem) precisam do worker
- Webhooks externos precisam da função automation-webhook
- Agendamentos precisam da função automation-cron + cron job

---

## 🆘 Suporte

Se algo não funcionar:

1. Verifique console do navegador (F12) para erros
2. Verifique logs da Edge Function no Supabase Dashboard
3. Execute o arquivo `AUTOMATION_DEBUG.sql` e compartilhe o resultado
4. Verifique a aba "Logs de Execução" na interface

---

**Última atualização:** 2025-01-18
