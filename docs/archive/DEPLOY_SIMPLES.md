# ⚡ Deploy Webhook - Versão Simplificada

## 🎯 O Problema com Variáveis

O Supabase gerenciado não permite definir variáveis customizadas no PostgreSQL por segurança.

**Solução:** Colocar a URL e a Service Role Key **diretamente na função SQL**.

---

## 📋 Passo a Passo (SIMPLES)

### 1️⃣ Habilitar pg_net

No **Supabase SQL Editor**, execute:

```sql
CREATE EXTENSION IF NOT EXISTS pg_net;
```

Resultado esperado: `CREATE EXTENSION` ou `extension "pg_net" already exists`

---

### 2️⃣ Pegar suas credenciais

**A. Project URL:**
- Vá em **Settings → API**
- Copie **Project URL** (ex: `https://xyzabc123.supabase.co`)

**B. Service Role Key:**
- Vá em **Settings → API**
- Copie **service_role** (clique em "Reveal")
- ⚠️ É um secret - não compartilhe!

---

### 3️⃣ Aplicar Migration EDITADA

**A. Abra o arquivo:**
```
supabase/migrations/20250118000004_automation_webhook_simple.sql
```

**B. Encontre estas linhas (por volta da linha 31-32):**
```sql
v_supabase_url TEXT := 'https://SEU-PROJETO.supabase.co'; -- ⚠️ MUDE AQUI
v_service_role_key TEXT := 'SUA_SERVICE_ROLE_KEY_AQUI';  -- ⚠️ MUDE AQUI
```

**C. Substitua pelos seus valores reais:**
```sql
v_supabase_url TEXT := 'https://xyzabc123.supabase.co'; -- Seu projeto
v_service_role_key TEXT := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'; -- Sua key
```

**D. Cole TODO o arquivo editado no Supabase SQL Editor e execute**

Resultado esperado: Várias linhas com `CREATE OR REPLACE FUNCTION`, `CREATE TRIGGER`, etc.

---

### 4️⃣ Re-deploy automation-executor

```bash
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow
supabase functions deploy automation-executor
```

---

### 5️⃣ Testar

**A. Teste via SQL:**

```sql
-- Substitua pelos IDs reais do seu sistema
SELECT * FROM trigger_automation(
  'new_message',
  'SEU_ORG_ID'::UUID,
  '{"message_id": "test", "body": "teste"}'::JSONB,
  '{
    "channel_id": "SEU_CHANNEL_ID",
    "channel_type": "whatsapp",
    "contact": {"phone": "+5511999999999"}
  }'::JSONB
);
```

**O que você deve ver:**
- Uma linha retornada com `automation_id` e `execution_id`
- Nos **Notices** (veja na parte de baixo do SQL Editor):
  - `NOTICE: Created execution XXX for automation YYY`
  - `NOTICE: HTTP request ZZZ sent for execution XXX`

**Se aparecer WARNING:**
- `ATENÇÃO: Configure a URL...` → Você não editou a função corretamente
- `ATENÇÃO: Configure a Service Role Key...` → Você não editou a key

**B. Verificar execução:**

```sql
SELECT * FROM automation_executions_crmecoup
ORDER BY started_at DESC
LIMIT 5;
```

Status deve mudar de `pending` → `running` → `completed` em alguns segundos.

**C. Teste com mensagem real:**

1. Envie uma mensagem pelo WhatsApp
2. Aguarde 5 segundos
3. Verifique nos Logs de Execução da automação

---

## 🐛 Troubleshooting

### Problema: "ATENÇÃO: Configure a URL..."

**Solução:**

Você não editou a função corretamente. Faça assim:

1. Vá em **Database → Functions** no Supabase
2. Procure por `call_automation_executor_simple`
3. Clique em **Edit Function**
4. Procure pelas linhas:
```sql
v_supabase_url TEXT := 'https://SEU-PROJETO.supabase.co';
v_service_role_key TEXT := 'SUA_SERVICE_ROLE_KEY_AQUI';
```
5. Substitua pelos valores reais
6. Clique em **Save**

### Problema: Execução fica "pending"

**Diagnóstico:**

```sql
-- Ver se o HTTP request foi criado
SELECT COUNT(*) FROM net._http_response;
```

Se retornar erro "relation does not exist", tudo bem - significa que pg_net está funcionando mas ainda não tem respostas.

**Verificar logs da função:**

Vá em **Edge Functions → automation-executor → Logs**

Você deve ver chamadas chegando. Se não estiver chegando nada, o HTTP request não está sendo enviado.

**Solução:**
1. Verifique se editou a função com URL e key corretas
2. Re-aplique a migration
3. Teste novamente

### Problema: "extension pg_net does not exist"

**Solução:**

Vá em **Database → Extensions** e habilite `pg_net` manualmente.

---

## ✅ Checklist

- [ ] Habilitar extensão `pg_net`
- [ ] Pegar Project URL (Settings → API)
- [ ] Pegar Service Role Key (Settings → API → service_role)
- [ ] Editar migration substituindo URL e Key
- [ ] Aplicar migration no SQL Editor
- [ ] Re-deploy automation-executor
- [ ] Testar com SQL
- [ ] Verificar que status muda para "completed"
- [ ] Testar com mensagem real

---

## 📊 Resultado Esperado

```
Mensagem Chega
    ↓
Trigger SQL cria execução "pending"
    ↓
Chama call_automation_executor_simple()
    ↓
pg_net.http_post() envia request
    ↓
automation-executor recebe e processa
    ↓
Envia mensagem via uazapi-send
    ↓
Marca execução como "completed"
    ↓
< 2 segundos total ⚡
```

---

**Próximo passo:** Edite o arquivo da migration e aplique! 🚀
