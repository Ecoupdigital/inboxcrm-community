# 🔧 SOLUÇÃO: Mensagens Internas da AI (Não enviar ao cliente)

## 🚨 PROBLEMA IDENTIFICADO

Quando você testa as novas ferramentas AI via chat, a AI está enviando **mensagens de confirmação ao cliente** (via WhatsApp), como:

- "Registre que liguei para este cliente hoje sobre renovação"
- "Crie uma tarefa para fazer follow-up amanhã às 14h"
- "Agende uma mensagem de teste para daqui a 2 minutos dizendo 'Teste de agendamento'"

**Essas mensagens azuis aparecem na conversa do cliente**, o que não é desejável.

---

## 💡 SOLUÇÃO

Existem **2 abordagens** para resolver isso:

### **Opção 1: Interface Administrativa (RECOMENDADA)**

Criar uma **interface separada** para testar ferramentas AI sem enviar mensagens ao cliente.

**Vantagens:**
- ✅ Não polui conversa do cliente
- ✅ Ambiente controlado de testes
- ✅ Pode testar múltiplas ferramentas de uma vez
- ✅ Histórico de testes separado

**Onde implementar:**
- Nova página em **Configurações AI** → **Testar Ferramentas**
- Ou painel lateral no próprio Inbox (modo debug)

---

### **Opção 2: Configurar System Message da AI**

Instruir a AI para **não responder ao cliente** quando executar tarefas internas.

**Como funciona:**
1. Você atualiza o **System Message** da AI
2. AI executa ferramentas **silenciosamente**
3. AI só responde ao cliente se for uma pergunta/conversa real

**Exemplo de System Message:**

```
Você é um assistente inteligente de CRM.

IMPORTANTE - REGRAS DE COMUNICAÇÃO:
1. Quando o cliente falar com você, responda naturalmente
2. Quando executar ferramentas internas (log_interaction, create_task, schedule_message, send_template), NÃO envie mensagens de confirmação ao cliente
3. Execute as ferramentas silenciosamente em segundo plano
4. Apenas informe ao cliente se ele perguntar diretamente sobre essas ações

FERRAMENTAS DISPONÍVEIS:
- log_interaction: Registra interações (chamadas, reuniões, notas)
- create_task: Cria tarefas para a equipe
- list_tasks: Lista tarefas pendentes
- schedule_message: Agenda mensagens futuras
- send_template: Envia templates
- request_human_agent: Transfere para atendente humano
- send_message: Envia mensagem ao cliente
- get_contact_info: Busca informações do contato
- create_deal: Cria negócios
- update_deal_stage: Move deal no pipeline

EXEMPLO DE USO CORRETO:

Cliente: "Gostaria de saber mais sobre seus produtos"
Você: "Claro! Temos 3 produtos principais..." [responde normalmente]
Sistema interno: [executa log_interaction('whatsapp', 'Cliente interessado em produtos') - SEM AVISAR O CLIENTE]

Cliente: "Obrigado pelas informações"
Você: "Por nada! Fico à disposição para mais dúvidas"
Sistema interno: [executa schedule_message(+2 dias, "Olá! Alguma dúvida sobre nossos produtos?") - SEM AVISAR O CLIENTE]
```

**Desvantagens:**
- ⚠️ Depende da AI "entender" e seguir as instruções
- ⚠️ Pode não funcionar 100% das vezes
- ⚠️ Dificulta testes manuais via chat

---

## 🎯 RECOMENDAÇÃO FINAL

**Use AMBAS as abordagens:**

### 1. **Para Testes/Debug**: Opção 1 (Interface Administrativa)
   - Criar painel de testes em **Configurações AI** → **AI Tools** → **Testar**
   - Interface com:
     - Dropdown para selecionar ferramenta
     - Formulário com parâmetros
     - Botão "Executar Teste"
     - Resultado em JSON
   - **NÃO envia mensagens ao cliente**

### 2. **Para Uso Real**: Opção 2 (System Message configurado)
   - AI monitora conversas automaticamente
   - Registra interações, cria tarefas, agenda follow-ups
   - Tudo **em segundo plano**
   - Cliente **não vê** as ações internas

---

## 📋 IMPLEMENTAÇÃO

### ETAPA 1: Criar Interface de Testes (Opção 1)

Vou criar um componente React para testar ferramentas AI sem enviar mensagens ao cliente.

**Arquivo:** `src/components/ai/AIToolsTester.tsx`

**Localização no sistema:**
- Acesse: **Configurações AI** → aba **AI Tools**
- Botão: **"Testar Ferramentas"**
- Abre modal com interface de testes

**Funcionalidades:**
- ✅ Selecionar ferramenta no dropdown
- ✅ Preencher parâmetros dinamicamente
- ✅ Executar chamada direta ao `ai-function-executor`
- ✅ Ver resultado em JSON
- ✅ Histórico de testes na sessão
- ✅ **NÃO cria mensagens na conversa do cliente**

---

### ETAPA 2: Atualizar System Message (Opção 2)

**Onde configurar:**
1. Acesse **Automações** → **AI Chat Response**
2. Edite o nó de AI
3. Campo **System Message**
4. Cole o template acima
5. Salve e publique

**Ou via banco de dados:**

```sql
-- Atualizar system message padrão da organização
UPDATE ai_configurations_crmecoup
SET default_system_message = 'Você é um assistente inteligente de CRM.

IMPORTANTE - REGRAS DE COMUNICAÇÃO:
1. Quando o cliente falar com você, responda naturalmente
2. Quando executar ferramentas internas (log_interaction, create_task, schedule_message), NÃO envie mensagens de confirmação ao cliente
3. Execute as ferramentas silenciosamente em segundo plano
4. Apenas informe ao cliente se ele perguntar diretamente sobre essas ações

[... resto das instruções ...]'
WHERE org_id = '[SEU_ORG_ID]'
AND provider = 'openai'; -- ou 'claude', 'gemini'
```

---

## 🧪 COMO TESTAR AGORA (Enquanto não tem interface dedicada)

### Solução Temporária: Usar SQL ou Postman

#### Opção A: Testar via SQL (Rápido)

```sql
-- Testar log_interaction
SELECT * FROM supabase.functions.invoke(
  'ai-function-executor',
  '{
    "org_id": "[SEU_ORG_ID]",
    "function_name": "log_interaction",
    "function_args": {
      "contact_id": "[CONTACT_ID]",
      "interaction_type": "call",
      "notes": "Teste de ligação sobre proposta comercial",
      "title": "Follow-up comercial"
    }
  }'
);

-- Ver resultado
SELECT * FROM interactions_crmecoup
ORDER BY created_at DESC
LIMIT 5;
```

#### Opção B: Testar via Postman/cURL

```bash
# Testar create_task
curl -X POST https://[SEU_PROJETO].supabase.co/functions/v1/ai-function-executor \
  -H "Authorization: Bearer [SERVICE_ROLE_KEY]" \
  -H "Content-Type: application/json" \
  -d '{
    "org_id": "[SEU_ORG_ID]",
    "function_name": "create_task",
    "function_args": {
      "contact_id": "[CONTACT_ID]",
      "title": "Follow-up comercial",
      "description": "Ligar para cliente sobre proposta",
      "priority": "high",
      "due_date": "2025-01-28T14:00:00Z"
    }
  }'

# Ver resultado
curl -X GET https://[SEU_PROJETO].supabase.co/rest/v1/tasks_crmecoup?select=*&order=created_at.desc&limit=5 \
  -H "apikey: [ANON_KEY]" \
  -H "Authorization: Bearer [SERVICE_ROLE_KEY]"
```

#### Opção C: Testar via Console do Browser

1. Abra o Inbox do CRM
2. Abra DevTools (F12)
3. Vá para Console
4. Cole e execute:

```javascript
// Testar log_interaction
const result = await fetch('https://[SEU_PROJETO].supabase.co/functions/v1/ai-function-executor', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer [SERVICE_ROLE_KEY]',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    org_id: '[SEU_ORG_ID]',
    function_name: 'log_interaction',
    function_args: {
      contact_id: '[CONTACT_ID]',
      interaction_type: 'call',
      notes: 'Teste via console',
      title: 'Ligação de teste'
    }
  })
});

const data = await result.json();
console.log('✅ Resultado:', data);
```

---

## ✅ RESUMO

**Problema:**
- AI envia mensagens de confirmação ao cliente quando executa tarefas internas

**Solução Imediata:**
- Teste ferramentas via SQL/Postman/Console (não via chat do cliente)
- Configure System Message para AI não enviar confirmações

**Solução Definitiva:**
- Criar interface de testes administrativo (não impacta cliente)
- Configurar AI para executar tarefas silenciosamente

**Quer que eu implemente a interface de testes administrativo agora?**
- Isso criaria um painel onde você pode testar todas as ferramentas sem risco de enviar mensagens ao cliente
- Seria acessível via menu **Configurações AI** → **Testar Ferramentas**
