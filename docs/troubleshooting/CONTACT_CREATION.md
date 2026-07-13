# 🔧 Troubleshooting: Trigger "Novo Contato" Não Está Funcionando

## Problema
Você criou uma automação com trigger "Novo Contato", mas quando cria um contato de teste, nada acontece.

---

## ✅ Checklist de Diagnóstico

Execute cada item abaixo em ordem para identificar o problema:

### 1️⃣ Verificar se a Automação Está Ativa

**No Supabase SQL Editor:**
```sql
SELECT
  id,
  name,
  trigger_type,
  is_active,
  org_id,
  created_at
FROM automations_crmecoup
WHERE trigger_type = 'new_contact'
ORDER BY created_at DESC;
```

**Resultados esperados:**
- ✅ Deve retornar pelo menos 1 linha
- ✅ `is_active` deve ser `true`
- ✅ `trigger_type` deve ser `'new_contact'`

**Se não retornar nada:** Você não tem uma automação com trigger "Novo Contato" criada!

**Se `is_active = false`:** A automação está desativada. Ative clicando no toggle na UI ou execute:
```sql
UPDATE automations_crmecoup
SET is_active = true
WHERE trigger_type = 'new_contact';
```

**IMPORTANTE:** Anote o `org_id` da automação para os próximos passos!

---

### 2️⃣ Verificar se a Automação Tem Nós (Workflow)

```sql
-- Substitua SEU_AUTOMATION_ID pelo ID da automação do passo 1
SELECT
  id,
  node_type,
  node_subtype,
  config
FROM automation_nodes_crmecoup
WHERE automation_id = 'SEU_AUTOMATION_ID'
ORDER BY created_at;
```

**Resultados esperados:**
- ✅ Deve retornar pelo menos 2 nós (trigger + action)
- ✅ O primeiro nó deve ter `node_type = 'trigger'` e `node_subtype = 'new_contact'`

**Se não retornar nada:** Sua automação está vazia! Você precisa adicionar nós no canvas:
1. Abra a automação na UI
2. Arraste o trigger "Novo Contato" para o canvas
3. Arraste uma ação (ex: "Enviar Mensagem")
4. Conecte os nós
5. Clique em "Salvar"

---

### 3️⃣ Verificar se os Nós Estão Conectados (Edges)

```sql
-- Substitua SEU_AUTOMATION_ID
SELECT
  id,
  source_node_id,
  target_node_id,
  source_handle
FROM automation_edges_crmecoup
WHERE automation_id = 'SEU_AUTOMATION_ID';
```

**Resultados esperados:**
- ✅ Deve retornar pelo menos 1 linha (conexão entre trigger e action)

**Se não retornar nada:** Os nós não estão conectados! Conecte-os no canvas:
1. Clique e arraste da bolinha do trigger até a ação
2. Clique em "Salvar"

---

### 4️⃣ Verificar se o Trigger SQL Existe no PostgreSQL

```sql
SELECT
  tgname AS trigger_name,
  tgrelid::regclass AS table_name,
  tgenabled AS enabled
FROM pg_trigger
WHERE tgname = 'automation_trigger_new_contact';
```

**Resultados esperados:**
- ✅ `trigger_name`: `automation_trigger_new_contact`
- ✅ `table_name`: `contacts_crmecoup`
- ✅ `enabled`: `O` (significa "enabled")

**Se não retornar nada:** O trigger SQL não foi criado! Execute a migration:

**Opção 1: Via Supabase CLI**
```bash
cd inbox-deal-flow
supabase db push
```

**Opção 2: Manualmente no SQL Editor**
Copie e execute o conteúdo do arquivo:
`supabase/migrations/20250118000001_automation_triggers.sql`

---

### 5️⃣ Verificar se a Função do Trigger Existe

```sql
SELECT
  proname AS function_name,
  pronargs AS num_args
FROM pg_proc
WHERE proname = 'trigger_automation_on_new_contact';
```

**Resultados esperados:**
- ✅ `function_name`: `trigger_automation_on_new_contact`

**Se não retornar nada:** Execute a migration (mesmo passo do item 4)

---

### 6️⃣ Verificar se o Contato Foi Criado na Mesma Organização

```sql
-- Veja os últimos contatos criados
SELECT
  id,
  name,
  phone,
  org_id,
  created_at
FROM contacts_crmecoup
ORDER BY created_at DESC
LIMIT 5;
```

**Compare o `org_id` do contato com o `org_id` da automação (passo 1):**
- ✅ Devem ser IGUAIS

**Se forem diferentes:** A automação só dispara para contatos da MESMA organização!
Solução: Crie o contato na organização correta ou ajuste a automação.

---

### 7️⃣ Verificar se Houve Execução da Automação

```sql
SELECT
  ae.id AS execution_id,
  ae.automation_id,
  a.name AS automation_name,
  ae.status,
  ae.started_at,
  ae.completed_at,
  ae.error_message,
  ae.trigger_data
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE a.trigger_type = 'new_contact'
ORDER BY ae.started_at DESC
LIMIT 10;
```

**Cenário 1: Retorna vazio**
- ❌ A automação NUNCA foi executada
- Problema: O trigger SQL não está disparando OU não há automação ativa

**Cenário 2: Retorna execuções com `status = 'completed'`**
- ✅ A automação está funcionando!
- Verifique se a ação esperada foi executada (ex: mensagem enviada)

**Cenário 3: Retorna execuções com `status = 'failed'`**
- ⚠️ A automação está disparando mas falhando
- Veja o `error_message` para identificar o problema

**Cenário 4: Retorna execuções com `status = 'pending'`**
- ⚠️ A automação está pendente (não foi processada)
- Problema: A Edge Function `automation-worker` não está rodando

---

### 8️⃣ Verificar Edge Functions Deployadas

No terminal:
```bash
cd inbox-deal-flow

# Verificar se as functions estão deployadas
supabase functions list

# Deploy das functions necessárias
supabase functions deploy automation-worker
supabase functions deploy automation-executor
```

**Se aparecer erro "command not found":**
Instale o Supabase CLI:
```bash
brew install supabase/tap/supabase
```

**Importante:** As Edge Functions precisam estar deployadas E rodando no Supabase para processar as automações!

---

### 9️⃣ Verificar Logs das Edge Functions

1. Acesse o **Supabase Dashboard**: https://supabase.com/dashboard
2. Selecione seu projeto
3. Vá em **Edge Functions** no menu lateral
4. Clique em `automation-worker`
5. Vá na aba **Logs**
6. Procure por erros recentes

Faça o mesmo para `automation-executor`.

---

### 🔟 Teste Manual: Disparar Trigger Direto no SQL

Execute este SQL para testar se o sistema funciona:

```sql
-- ATENÇÃO: Substitua SEU_ORG_ID pelo org_id real da sua organização!

SELECT trigger_automation(
  'new_contact',                          -- trigger_type
  'SEU_ORG_ID'::UUID,                    -- org_id (SUBSTITUA!)
  jsonb_build_object(
    'contact_id', gen_random_uuid(),
    'name', 'Teste Manual',
    'phone', '+5511999999999',
    'email', 'teste@exemplo.com',
    'timestamp', now()
  ),
  jsonb_build_object(
    'contact', jsonb_build_object(
      'id', gen_random_uuid(),
      'name', 'Teste Manual',
      'phone', '+5511999999999'
    )
  )
);
```

**Se retornar uma linha:**
- ✅ A função `trigger_automation` está funcionando!
- Agora execute o passo 7 novamente para ver se criou uma execução

**Se retornar vazio:**
- ❌ Não há automação ativa com `trigger_type='new_contact'` para esse `org_id`

---

## 🚨 Problemas Comuns e Soluções

### Problema 1: "A automação está ativa mas nunca executa"

**Possíveis causas:**
1. Trigger SQL não existe → Aplicar migration (passo 4)
2. Contato criado em outra organização → Verificar org_id (passo 6)
3. Automação sem nós → Adicionar nós no canvas (passo 2)
4. Nós não conectados → Conectar nós (passo 3)

---

### Problema 2: "Execução fica 'pending' para sempre"

**Causa:** Edge Function `automation-worker` não está processando a fila

**Solução:**
```bash
cd inbox-deal-flow
supabase functions deploy automation-worker
```

Depois, verifique os logs da function no Dashboard do Supabase.

---

### Problema 3: "Execução falha (status='failed')"

**Solução:** Veja o `error_message` no passo 7:

```sql
SELECT
  error_message,
  trigger_data,
  context_data
FROM automation_executions_crmecoup
WHERE status = 'failed'
ORDER BY started_at DESC
LIMIT 1;
```

Erros comuns:
- **"Channel not found"**: O canal de mensagem não existe
- **"Contact not found"**: O contato não existe (pode ter sido deletado)
- **"Invalid template"**: Template da mensagem tem erro de sintaxe
- **"Timeout"**: A execução demorou muito (> 5 minutos)

---

### Problema 4: "Trigger dispara mas ação não executa"

**Solução:** Veja os logs detalhados dos nós:

```sql
SELECT
  an.node_type,
  an.node_subtype,
  ane.status,
  ane.error_message,
  ane.input_data,
  ane.output_data
FROM automation_node_executions_crmecoup ane
LEFT JOIN automation_nodes_crmecoup an ON an.id = ane.node_id
WHERE ane.execution_id = 'SEU_EXECUTION_ID'  -- Pegue do passo 7
ORDER BY ane.started_at;
```

Verifique qual nó falhou e por quê.

---

### Problema 5: "Criou contato mas trigger não disparou"

**Diagnóstico:**

1. Verifique se o trigger está habilitado:
```sql
SELECT tgenabled
FROM pg_trigger
WHERE tgname = 'automation_trigger_new_contact';
```

Se retornar `D` (disabled), habilite:
```sql
ALTER TABLE contacts_crmecoup
ENABLE TRIGGER automation_trigger_new_contact;
```

2. Verifique se RLS está bloqueando:
```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE tablename = 'automation_executions_crmecoup';
```

Se `rowsecurity = true`, pode estar bloqueando. Para testes, use o service_role key.

---

## 📋 Checklist Final de Verificação

Antes de pedir ajuda, verifique:

- [ ] Automação existe e está ativa (`is_active = true`)
- [ ] Automação tem nós (trigger + action)
- [ ] Nós estão conectados (edges)
- [ ] Trigger SQL existe e está habilitado
- [ ] Função `trigger_automation_on_new_contact` existe
- [ ] Contato criado está na mesma organização da automação
- [ ] Edge Functions deployadas (`automation-worker` e `automation-executor`)
- [ ] Não há erros nos logs das Edge Functions
- [ ] Teste manual funciona (passo 10)

---

## 🛠️ Script de Diagnóstico Completo

Execute o arquivo `DEBUG_NEW_CONTACT_TRIGGER.sql` no Supabase SQL Editor:

```bash
# Abra este arquivo no Supabase Dashboard:
inbox-deal-flow/DEBUG_NEW_CONTACT_TRIGGER.sql
```

Ele executa todos os passos de diagnóstico automaticamente.

---

## 📞 Ainda não funciona?

Se após seguir todos os passos acima o trigger ainda não funcionar:

1. **Capture os seguintes dados:**
   - Resultado do script `DEBUG_NEW_CONTACT_TRIGGER.sql`
   - Logs da Edge Function `automation-worker`
   - Logs da Edge Function `automation-executor`
   - Screenshot da automação no canvas

2. **Verifique o console do navegador:**
   - Abra DevTools (F12)
   - Vá na aba Console
   - Crie um contato
   - Veja se há erros em vermelho

3. **Teste com dry-run:**
   - Na UI da automação, clique em "Testar"
   - Use modo "Dry Run" (simulação)
   - Veja se há erros

---

## 🎯 Teste End-to-End

Teste completo do sistema:

```sql
-- 1. Criar automação de teste (se ainda não existe)
-- Faça isso na UI do sistema

-- 2. Inserir contato de teste
-- ATENÇÃO: Substitua SEU_ORG_ID!
INSERT INTO contacts_crmecoup (
  org_id,
  name,
  phone,
  email
) VALUES (
  'SEU_ORG_ID'::UUID,
  'Teste Automação',
  '+5511987654321',
  'teste@exemplo.com'
)
RETURNING id, name, created_at;

-- 3. IMEDIATAMENTE após, verificar execução
SELECT
  ae.id,
  ae.status,
  ae.started_at,
  ae.error_message
FROM automation_executions_crmecoup ae
LEFT JOIN automations_crmecoup a ON a.id = ae.automation_id
WHERE a.trigger_type = 'new_contact'
ORDER BY ae.started_at DESC
LIMIT 1;

-- Se aparecer uma linha: FUNCIONOU! ✅
-- Se não aparecer nada: Revise os passos 1-9
```

---

**Boa sorte! 🚀**
