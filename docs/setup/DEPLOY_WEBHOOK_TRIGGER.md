# ⚡ Deploy: Webhook Trigger Instantâneo

## Como Funciona

Quando uma mensagem chega:
1. Trigger SQL detecta nova mensagem
2. Cria execução com status `pending`
3. **Chama automation-executor via HTTP IMEDIATAMENTE**
4. Automação executa em < 1 segundo ⚡

---

## 📋 Passo a Passo

### 1️⃣ Re-deploy do Automation-Executor

```bash
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow
supabase functions deploy automation-executor
```

Esse deploy é necessário porque adicionamos suporte para `execution_id`.

---

### 2️⃣ Aplicar Migration no Supabase

Vá em **Supabase Dashboard → SQL Editor → New Query**

Cole e execute este SQL:

```sql
-- Habilitar extensão pg_net
CREATE EXTENSION IF NOT EXISTS pg_net;
```

Depois, cole e execute o conteúdo completo do arquivo:
```
supabase/migrations/20250118000003_automation_webhook_trigger.sql
```

Ou simplesmente rode via CLI:
```bash
supabase db push
```

---

### 3️⃣ Configurar Variáveis do Banco

**IMPORTANTE:** Você precisa configurar a URL e a Service Role Key.

No **Supabase SQL Editor**, execute:

```sql
-- Substitua pelos valores reais do seu projeto
ALTER DATABASE postgres SET app.supabase_url = 'https://SEU-PROJETO.supabase.co';
ALTER DATABASE postgres SET app.supabase_service_role_key = 'SUA_SERVICE_ROLE_KEY_AQUI';
```

**Como pegar os valores:**

1. **Supabase URL:**
   - Supabase Dashboard → Settings → API
   - Copie o campo **Project URL** (ex: `https://abcdefgh.supabase.co`)

2. **Service Role Key:**
   - Supabase Dashboard → Settings → API
   - Copie o campo **service_role** (⚠️ É um secret - não compartilhe!)
   - Clique em "Reveal" se estiver oculto

**Exemplo real:**
```sql
ALTER DATABASE postgres SET app.supabase_url = 'https://xyzabc123.supabase.co';
ALTER DATABASE postgres SET app.supabase_service_role_key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...';
```

---

### 4️⃣ Verificar se Está Configurado

Execute no SQL Editor:

```sql
-- Deve retornar sua URL
SELECT current_setting('app.supabase_url', true);

-- Deve retornar sua Service Role Key
SELECT current_setting('app.supabase_service_role_key', true);
```

Se retornar `NULL`, repita o passo 3.

---

## 🧪 Testar

### Teste 1: Criar execução manual via SQL

```sql
-- Testar função trigger_automation diretamente
SELECT * FROM trigger_automation(
  'new_message',
  'SEU_ORG_ID'::UUID,
  '{"message_id": "test", "body": "teste"}'::JSONB,
  '{"channel_id": "SEU_CHANNEL_ID", "channel_type": "whatsapp", "contact": {"phone": "+5511999999999"}}'::JSONB
);
```

Você deve ver:
- ✅ Linha retornada com `automation_id` e `execution_id`
- ✅ No log: `NOTICE: Created execution XXX for automation YYY`
- ✅ No log: `NOTICE: HTTP request ZZZ sent for execution XXX`

### Teste 2: Verificar execuções

```sql
SELECT
  ae.id,
  ae.status,
  ae.started_at,
  ae.completed_at,
  ae.error_message,
  a.name as automation_name
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
ORDER BY ae.started_at DESC
LIMIT 5;
```

Status esperado após alguns segundos: `completed` ou `failed`

Se ficar `pending` ou `running`, veja Troubleshooting abaixo.

### Teste 3: Enviar mensagem real

1. Configure uma automação com trigger **"Receber mensagem"**
2. Certifique-se que está **ativa** (toggle verde)
3. Envie uma mensagem de teste pelo WhatsApp
4. Aguarde **< 5 segundos**
5. Verifique a aba **"Logs de Execução"** na automação
6. ✅ Deve aparecer com status `completed`!

---

## 🐛 Troubleshooting

### Problema: Execuções ficam `pending`

**Causa:** HTTP request não está sendo enviado

**Diagnóstico:**
```sql
-- Ver warnings nos logs do PostgreSQL
SELECT * FROM pg_stat_statements WHERE query LIKE '%trigger_automation%' LIMIT 10;
```

**Soluções:**

1. **Verificar se variáveis estão configuradas:**
```sql
SELECT current_setting('app.supabase_url', true);
SELECT current_setting('app.supabase_service_role_key', true);
```
Se retornar `NULL`, execute novamente o Passo 3.

2. **Verificar se pg_net está habilitada:**
```sql
SELECT * FROM pg_extension WHERE extname = 'pg_net';
```
Se não retornar nada, execute:
```sql
CREATE EXTENSION pg_net;
```

3. **Ver requisições HTTP enviadas:**
```sql
SELECT * FROM net.http_request_queue ORDER BY created_at DESC LIMIT 10;
```

### Problema: Erro "extension pg_net does not exist"

**Solução:**

Vá em **Supabase Dashboard → Database → Extensions**

Procure por `pg_net` e clique em **Enable**.

Depois execute novamente a migration.

### Problema: HTTP request retorna erro 401

**Causa:** Service Role Key incorreta

**Solução:**

1. Vá em Settings → API
2. Copie novamente a **service_role** key (clique em Reveal)
3. Execute novamente:
```sql
ALTER DATABASE postgres SET app.supabase_service_role_key = 'NOVA_KEY_AQUI';
```

### Problema: Automação não dispara

**Verificar se trigger está ativo:**
```sql
SELECT tgname, tgenabled
FROM pg_trigger
WHERE tgname = 'automation_trigger_new_message';
```

Deve retornar `tgenabled = 'O'` (enabled)

**Verificar se automação está ativa:**
```sql
SELECT id, name, trigger_type, is_active
FROM automations_crmecoup
WHERE trigger_type = 'new_message';
```

`is_active` deve ser `true`

---

## 📊 Monitoramento

### Ver requisições HTTP recentes

```sql
SELECT
  id,
  created_at,
  method,
  url,
  headers->>'Authorization' as has_auth,
  (body::jsonb)->>'automation_id' as automation_id,
  (body::jsonb)->>'execution_id' as execution_id
FROM net.http_request_queue
ORDER BY created_at DESC
LIMIT 10;
```

### Ver execuções das últimas 24h

```sql
SELECT
  status,
  COUNT(*) as total,
  AVG(EXTRACT(EPOCH FROM (completed_at - started_at))) as avg_duration_seconds
FROM automation_executions_crmecoup
WHERE started_at > NOW() - INTERVAL '24 hours'
GROUP BY status;
```

### Ver logs de erro

```sql
SELECT
  ae.id,
  ae.started_at,
  ae.error_message,
  a.name as automation_name
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE ae.status = 'failed'
  AND ae.started_at > NOW() - INTERVAL '24 hours'
ORDER BY ae.started_at DESC;
```

---

## ✅ Checklist de Deploy

- [ ] Deploy `automation-executor` com suporte a `execution_id`
- [ ] Aplicar migration `20250118000003_automation_webhook_trigger.sql`
- [ ] Habilitar extensão `pg_net` no Supabase
- [ ] Configurar `app.supabase_url`
- [ ] Configurar `app.supabase_service_role_key`
- [ ] Verificar configuração com `current_setting()`
- [ ] Testar com SQL manual
- [ ] Enviar mensagem de teste real
- [ ] Verificar logs de execução

---

## 🎯 Resultado Esperado

Após configurar tudo:

```
Mensagem Chega → Trigger SQL → HTTP Request → automation-executor
                     ↓
                 < 1 segundo
                     ↓
                Mensagem Enviada ✅
```

---

**Próximo passo:** Execute os passos 1-4 acima! 🚀

Se tiver algum erro, confira a seção de Troubleshooting ou me avise!
