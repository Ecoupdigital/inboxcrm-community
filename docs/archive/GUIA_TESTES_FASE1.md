# 🧪 GUIA DE TESTES - FASE 1
## Sistema de AI Function Calling - CRM eCoup

**Data:** 2025-01-27
**Objetivo:** Testar as 6 novas ferramentas AI implementadas

---

## 📋 PRÉ-REQUISITOS

✅ Migrations executadas no Supabase
✅ Edge Functions deployadas (`ai-function-executor`, `send-scheduled-messages`)
✅ Cron job configurado para `send-scheduled-messages`
✅ Você tem acesso ao frontend do CRM (localhost ou produção)

---

## 🎯 COMO TESTAR AS FUNCIONALIDADES

### Opção 1: 🤖 **TESTE VIA CHAT AI (RECOMENDADO)**

Esta é a forma mais prática - use o próprio chat AI do CRM para testar as ferramentas.

#### Onde encontrar o chat:
1. Acesse seu CRM: `http://localhost:5173` (ou URL de produção)
2. Faça login com suas credenciais
3. Vá para **Inbox** → selecione uma **conversa ativa**
4. O chat AI já está integrado nas conversas

---

## 🧪 TESTES INDIVIDUAIS

### ✅ TESTE 1: `log_interaction` - Registrar Interações

**O que faz:** Registra interações (chamadas, reuniões, notas, emails) com contatos

**Como testar via chat:**

1. Abra uma conversa com qualquer contato
2. Digite no chat:

```
Registre uma interação de tipo 'call' com este contato.
Título: "Ligação sobre proposta comercial"
Notas: "Cliente demonstrou interesse no produto Premium. Pediu orçamento para 50 usuários. Follow-up em 3 dias."
```

**Resultado esperado:**
- ✅ AI responde: "Interação registrada com sucesso para [Nome do Contato]"
- ✅ Verificar no banco de dados:
  ```sql
  SELECT * FROM interactions_crmecoup
  ORDER BY created_at DESC
  LIMIT 5;
  ```

**Variações para testar:**
```
Registre uma reunião que tive hoje com este contato sobre renovação de contrato.

Adicione uma nota: "Cliente solicitou demonstração técnica para próxima semana"

Registre que enviei um email de follow-up para este contato hoje.
```

---

### ✅ TESTE 2: `send_template` - Enviar Template de Mensagem

**O que faz:** Envia mensagens usando templates pré-configurados com substituição de variáveis

**Como testar via chat:**

1. Abra uma conversa com qualquer contato
2. Digite no chat:

```
Envie o template "Boas-vindas" para este contato.
Use o nome: João Silva
Nome da empresa: eCoup CRM
```

**Resultado esperado:**
- ✅ AI responde: "Template 'Boas-vindas' enviado com sucesso para [Nome]"
- ✅ Mensagem aparece na conversa com variáveis substituídas
- ✅ Verificar no banco:
  ```sql
  SELECT * FROM messages_crmecoup
  WHERE direction = 'out'
  ORDER BY created_at DESC
  LIMIT 5;

  -- Ver templates disponíveis
  SELECT name, content, usage_count
  FROM message_templates_crmecoup;
  ```

**Templates pré-configurados disponíveis:**
- `Boas-vindas`
- `Confirmação de Pedido`
- `Follow-up Pós-Venda`
- `Lembrete de Pagamento`
- `Agradecimento`

**Variações para testar:**
```
Envie o template "Follow-up Pós-Venda" mencionando o produto "CRM Premium"

Use o template de agradecimento para este cliente
```

---

### ✅ TESTE 3: `create_task` - Criar Tarefa

**O que faz:** Cria tarefas vinculadas a contatos/deals

**Como testar via chat:**

1. Abra uma conversa com qualquer contato
2. Digite no chat:

```
Crie uma tarefa para ligar para este contato amanhã às 14h.
Título: "Follow-up comercial"
Descrição: "Discutir proposta e tirar dúvidas sobre integração"
Prioridade: alta
```

**Resultado esperado:**
- ✅ AI responde: "Tarefa criada com sucesso: Follow-up comercial"
- ✅ Verificar no banco:
  ```sql
  SELECT * FROM tasks_crmecoup
  ORDER BY created_at DESC
  LIMIT 5;
  ```

**Variações para testar:**
```
Crie uma tarefa urgente para enviar proposta comercial até sexta-feira

Lembre-me de fazer follow-up com este cliente daqui a 3 dias
```

---

### ✅ TESTE 4: `list_tasks` - Listar Tarefas

**O que faz:** Lista tarefas com filtros (status, prioridade, atrasadas)

**Como testar via chat:**

1. Digite no chat:

```
Liste minhas tarefas pendentes

Mostre as tarefas atrasadas

Quais são as tarefas de alta prioridade?

Liste todas as tarefas relacionadas a este contato
```

**Resultado esperado:**
- ✅ AI responde com lista formatada de tarefas
- ✅ Mostra status, prioridade, data de vencimento
- ✅ Indica se está atrasada (🔴)

---

### ✅ TESTE 5: `schedule_message` - Agendar Mensagem

**O que faz:** Agenda mensagens para envio futuro (processadas pelo cron job)

**Como testar via chat:**

1. Abra uma conversa com qualquer contato
2. Digite no chat:

```
Agende uma mensagem para este contato daqui a 2 minutos.
Mensagem: "Olá! Este é um teste de mensagem agendada do CRM eCoup."
```

**Resultado esperado:**
- ✅ AI responde: "Mensagem agendada com sucesso para [data/hora]"
- ✅ Verificar no banco:
  ```sql
  SELECT * FROM scheduled_messages_crmecoup
  WHERE status = 'pending'
  ORDER BY scheduled_for ASC;
  ```
- ✅ **AGUARDE 2 MINUTOS** - O cron job executará automaticamente
- ✅ Mensagem deve aparecer na conversa
- ✅ Verificar status mudou para 'sent':
  ```sql
  SELECT id, status, scheduled_for, sent_at
  FROM scheduled_messages_crmecoup
  ORDER BY created_at DESC
  LIMIT 5;
  ```

**Variações para testar:**
```
Agende uma mensagem de follow-up para amanhã às 10h da manhã

Programe o envio de um lembrete para este cliente na próxima segunda-feira
```

**⚠️ IMPORTANTE:** O cron job processa mensagens a cada 1 minuto. Se não funcionar:
1. Verifique se o cron está configurado no Supabase Dashboard
2. Veja logs da Edge Function `send-scheduled-messages`
3. Verifique se `scheduled_for` está no passado (mensagens futuras não são processadas)

---

### ✅ TESTE 6: `request_human_agent` - Solicitar Atendente Humano

**O que faz:** Transfere conversa de AI para atendente humano

**Como testar via chat:**

1. Abra uma conversa com qualquer contato
2. Digite no chat:

```
Preciso falar com um atendente humano

Quero ser atendido por uma pessoa real

Transferir para atendimento humano
```

**Resultado esperado:**
- ✅ AI responde: "Transferindo para atendente humano..."
- ✅ AI **para de responder** automaticamente
- ✅ Verificar no banco:
  ```sql
  SELECT id, contact_id, is_ai_enabled, handover_reason, handed_over_at
  FROM conversations_crmecoup
  WHERE is_ai_enabled = false
  ORDER BY handed_over_at DESC
  LIMIT 5;

  -- Ver histórico de handovers
  SELECT * FROM handover_logs_crmecoup
  ORDER BY created_at DESC
  LIMIT 10;
  ```

**Como retomar AI:**
- Na interface do CRM (frontend), deve haver um botão "Retomar AI" ou similar
- Ou via SQL (temporário para teste):
  ```sql
  SELECT resume_ai_conversation('[conversation_id]');
  ```

---

## 🔍 TESTE INTEGRADO COMPLETO

**Cenário Real:** Simule um fluxo completo de vendas

1. **Iniciar conversa** com um novo contato
   ```
   Olá, gostaria de saber mais sobre seus produtos
   ```

2. **AI responde e registra interação**
   ```
   (AI deve responder automaticamente)
   Registre esta interação como 'whatsapp' com notas: "Cliente interessado em produtos"
   ```

3. **Enviar template de boas-vindas**
   ```
   Envie o template "Boas-vindas" usando nome: [Nome do Contato]
   ```

4. **Criar tarefa de follow-up**
   ```
   Crie uma tarefa de follow-up para amanhã às 14h com prioridade alta
   ```

5. **Agendar mensagem de lembrete**
   ```
   Agende uma mensagem para daqui a 5 minutos: "Olá! Alguma dúvida sobre nossos produtos?"
   ```

6. **Listar tarefas pendentes**
   ```
   Mostre minhas tarefas pendentes
   ```

7. **Aguardar 5 minutos** - mensagem agendada deve chegar

8. **Solicitar atendimento humano** (se necessário)
   ```
   Preciso falar com um vendedor
   ```

---

## 📊 VERIFICAÇÃO NO BANCO DE DADOS

### Ver todas as chamadas de ferramentas AI

```sql
SELECT
  function_name,
  COUNT(*) as total,
  SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as sucessos,
  SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as erros
FROM ai_function_calls_crmecoup
WHERE created_at > NOW() - INTERVAL '1 hour'
GROUP BY function_name
ORDER BY total DESC;
```

### Ver últimas interações registradas

```sql
SELECT
  i.id,
  c.name as contact_name,
  i.interaction_type,
  i.title,
  i.notes,
  i.occurred_at
FROM interactions_crmecoup i
JOIN contacts_crmecoup c ON c.id = i.contact_id
ORDER BY i.created_at DESC
LIMIT 10;
```

### Ver tarefas criadas pela AI

```sql
SELECT
  t.id,
  t.title,
  t.status,
  t.priority,
  t.due_date,
  CASE
    WHEN t.due_date < NOW() AND t.status != 'completed' THEN '🔴 ATRASADA'
    ELSE '✅ OK'
  END as status_visual,
  c.name as contact_name
FROM tasks_crmecoup t
LEFT JOIN contacts_crmecoup c ON c.id = t.contact_id
WHERE t.created_by IS NULL  -- Criadas pela AI
ORDER BY t.created_at DESC
LIMIT 10;
```

### Ver mensagens agendadas (status)

```sql
SELECT
  id,
  scheduled_for,
  status,
  sent_at,
  CASE
    WHEN status = 'sent' THEN '✅ Enviada'
    WHEN status = 'pending' AND scheduled_for <= NOW() THEN '⏳ Processando'
    WHEN status = 'pending' THEN '📅 Agendada'
    WHEN status = 'failed' THEN '❌ Falhou'
    ELSE status
  END as status_visual,
  body
FROM scheduled_messages_crmecoup
ORDER BY scheduled_for DESC
LIMIT 20;
```

### Ver conversas transferidas para humanos

```sql
SELECT
  c.id,
  co.name as contact_name,
  c.handover_reason,
  c.handed_over_at,
  c.is_ai_enabled
FROM conversations_crmecoup c
JOIN contacts_crmecoup co ON co.id = c.contact_id
WHERE c.handed_over_at IS NOT NULL
ORDER BY c.handed_over_at DESC
LIMIT 10;
```

---

## 🐛 TROUBLESHOOTING

### Problema: AI não está chamando as ferramentas

**Possíveis causas:**
1. System message da AI não menciona as novas ferramentas
2. `ai-function-executor` não foi deployado corretamente
3. Erro de permissão (RLS)

**Solução:**
```sql
-- Verificar se a AI está recebendo as ferramentas
SELECT function_name, COUNT(*)
FROM ai_function_calls_crmecoup
GROUP BY function_name;

-- Se não aparecer nenhuma das 6 novas, verificar logs da Edge Function
```

### Problema: Mensagens agendadas não estão sendo enviadas

**Possíveis causas:**
1. Cron job não configurado
2. Edge Function `send-scheduled-messages` com erro
3. `scheduled_for` está no futuro (correto - aguardar)

**Solução:**
1. Verificar cron no Supabase Dashboard → Edge Functions → send-scheduled-messages
2. Ver logs da função:
   ```bash
   supabase functions logs send-scheduled-messages --tail
   ```
3. Testar manualmente:
   ```bash
   curl -X POST https://[SEU_PROJETO].supabase.co/functions/v1/send-scheduled-messages \
     -H "Authorization: Bearer [SERVICE_ROLE_KEY]"
   ```

### Problema: Template não encontrado

**Solução:**
```sql
-- Verificar templates existentes
SELECT name, category, is_active
FROM message_templates_crmecoup;

-- Se vazio, executar seed novamente (está na migration)
```

### Problema: Erro de permissão (RLS)

**Solução:**
```sql
-- Verificar RLS policies
SELECT tablename, policyname
FROM pg_policies
WHERE tablename IN (
  'interactions_crmecoup',
  'message_templates_crmecoup',
  'tasks_crmecoup',
  'scheduled_messages_crmecoup'
);

-- Se necessário, reexecutar migration
```

---

## ✅ CHECKLIST FINAL

Após completar todos os testes:

- [ ] ✅ `log_interaction` funcionando
- [ ] ✅ `send_template` funcionando
- [ ] ✅ `create_task` funcionando
- [ ] ✅ `list_tasks` funcionando
- [ ] ✅ `schedule_message` funcionando
- [ ] ✅ Cron job processando mensagens agendadas
- [ ] ✅ `request_human_agent` funcionando
- [ ] ✅ Sem erros no console/logs
- [ ] ✅ Dados sendo salvos corretamente no banco

---

## 🎉 PRÓXIMOS PASSOS

Se todos os testes passaram:

1. **Comunicar aos usuários** sobre as novas funcionalidades
2. **Atualizar system message da AI** para mencionar as novas ferramentas
3. **Monitorar uso** nas primeiras semanas
4. **Coletar feedback** dos usuários
5. **Planejar Fase 2** (Calendar System)

---

**Documentação Completa:**
- `FASE1_IMPLEMENTACAO_COMPLETA.md` - Detalhes técnicos
- `PLANO_IMPLEMENTACAO_FASE1.md` - Plano original
- `RESUMO_IMPLEMENTACAO_AI.md` - Visão geral do sistema

**Suporte:**
- Logs: Supabase Dashboard → Logs
- Banco: Supabase Dashboard → SQL Editor
- Código: `/inbox-deal-flow/supabase/`
