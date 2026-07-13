# 🚀 PRÓXIMOS PASSOS - AI FUNCTION CALLING INTEGRADO

## ✅ O QUE FOI IMPLEMENTADO

### 1. Edge Functions Criadas
- ✅ `ai-function-executor` - Executa as 19 AI Tools
- ✅ `process-document` - Processa uploads de documentos
- ✅ **NOVO:** `ai-chat-with-tools` - Chat AI com Function Calling Loop

### 2. Automation Executor Atualizado
- ✅ Nó `ai_chat` agora suporta function calling automático
- ✅ Integração completa com `ai-chat-with-tools`
- ✅ Variáveis de contexto para armazenar tool calls

### 3. Migrations SQL
- ✅ `ai_tools_crmecoup` - 19 tools cadastradas
- ✅ `ai_function_calls_crmecoup` - Logs de execução
- ✅ Storage bucket para knowledge base

---

## 📋 PASSO A PASSO - DEPLOY NO SUPABASE

### PASSO 1: Criar Nova Edge Function `ai-chat-with-tools`

1. Vá em **Edge Functions** no Supabase Dashboard
2. Clique em **"Create a new function"**
3. Nome: `ai-chat-with-tools`
4. Cole o código de: `supabase/functions/ai-chat-with-tools/index.ts`
5. Deploy

**Importante:** Esta função implementa o loop de function calling:
- AI pode chamar múltiplas tools em uma única conversa
- Suporta OpenAI e Claude
- Executa até 5 iterações de tool calls por padrão
- Logs automáticos na tabela `ai_function_calls_crmecoup`

### PASSO 2: Atualizar Edge Function `automation-executor`

A função `automation-executor/index.ts` foi atualizada para suportar function calling.

**Você precisa substituir o código no Supabase:**

1. Vá em **Edge Functions** no Dashboard
2. Encontre a função `automation-executor`
3. Cole o **novo código** de: `supabase/functions/automation-executor/index.ts`
4. Deploy

**O que mudou:**
- Nó `ai_chat` agora verifica se function calling está habilitado
- Chama `ai-chat-with-tools` quando `enable_function_calling = true`
- Armazena tool calls executadas em `{{ai_response_tool_calls}}`

### PASSO 3: Verificar Variáveis de Ambiente

Certifique-se de que as seguintes variáveis estão configuradas:

1. Vá em **Project Settings** > **Edge Functions**
2. Verifique se existe: `OPENAI_API_KEY`
3. Se não existir, adicione sua chave da OpenAI

---

## 🎯 COMO USAR NO FLOW BUILDER

### Configuração do Nó AI Chat

Ao criar um nó **AI Chat** na automação, você pode configurar:

```json
{
  "system_message": "Você é um assistente de vendas. Use as ferramentas disponíveis para ajudar o cliente.",
  "user_message": "{{message.body}}",
  "enable_function_calling": true,
  "enabled_tools": [
    "get_contact_info",
    "create_deal",
    "send_message",
    "search_knowledge_base"
  ],
  "max_tool_iterations": 5,
  "save_response_to": "ai_response",
  "temperature": 0.7,
  "max_tokens": 1000
}
```

### Campos Importantes:

- **`enable_function_calling`** (boolean): Ativa/desativa function calling
  - `true`: USA `ai-chat-with-tools` (com acesso às 19 tools)
  - `false`: USA `ai-chat-completion` (apenas chat, sem tools)

- **`enabled_tools`** (array): Lista de tools específicas que a AI pode usar
  - Se vazio `[]`: AI tem acesso a TODAS as 19 tools
  - Se preenchido: AI só pode usar as tools listadas

- **`max_tool_iterations`** (number): Quantas vezes a AI pode chamar tools
  - Padrão: 5
  - Previne loops infinitos

- **`save_response_to`** (string): Nome da variável para armazenar a resposta
  - Padrão: `ai_response`
  - Pode ser acessada em nós seguintes via `{{ai_response}}`

### Variáveis de Saída:

Após execução do nó, você terá acesso a:

- `{{ai_response}}` - Resposta final da AI
- `{{ai_response_tool_calls}}` - Array com todas as tools executadas
- Cada tool executada também gera log em `ai_function_calls_crmecoup`

---

## 🧪 TESTE COMPLETO - FLUXO END-TO-END

### Cenário: Cliente pergunta sobre um produto

**1. Trigger:** Mensagem recebida com texto "Quanto custa o produto X?"

**2. Nó AI Chat:**
```json
{
  "system_message": "Você é um assistente de vendas. Busque informações na base de conhecimento e crie deals para clientes interessados.",
  "user_message": "{{message.body}}",
  "enable_function_calling": true,
  "enabled_tools": [
    "search_knowledge_base",
    "create_deal",
    "send_message"
  ]
}
```

**3. O que acontece:**

a) AI recebe a pergunta do cliente
b) AI decide chamar `search_knowledge_base` para buscar info sobre "produto X"
c) `ai-chat-with-tools` executa a tool via `ai-function-executor`
d) AI recebe o resultado da busca
e) AI formula uma resposta com base na info encontrada
f) Se cliente demonstrar interesse, AI pode chamar `create_deal`
g) AI retorna resposta final para o cliente

**4. Logs gerados:**

- `automation_executions_crmecoup` - Execução da automação
- `automation_node_executions_crmecoup` - Execução do nó AI Chat
- `ai_function_calls_crmecoup` - Cada tool call (search_knowledge_base, create_deal, etc)
- `ai_execution_logs_crmecoup` - Chamadas à API da OpenAI/Claude

---

## 📊 TOOLS DISPONÍVEIS (19 TOTAL)

### CRM Tools (8)
1. `get_contact_info` - Buscar informações de contato
2. `update_contact` - Atualizar dados do contato
3. `create_deal` - Criar novo negócio
4. `update_deal_stage` - Mover deal no pipeline
5. `get_deal_info` - Buscar informações do deal
6. `add_tag` - Adicionar tag ao contato
7. `remove_tag` - Remover tag do contato
8. `get_pipeline_stages` - Listar estágios do pipeline

### Communication Tools (3)
9. `send_message` - Enviar mensagem via WhatsApp/Instagram
10. `schedule_message` - Agendar mensagem futura
11. `send_template` - Enviar template pré-configurado

### Task Tools (5)
12. `create_task` - Criar tarefa
13. `list_tasks` - Listar tarefas pendentes
14. `check_availability` - Verificar agenda
15. `schedule_meeting` - Agendar reunião
16. `cancel_meeting` - Cancelar reunião

### Automation Tools (3)
17. `trigger_automation` - Disparar outra automação
18. `search_knowledge_base` - Buscar na base de conhecimento
19. `log_interaction` - Registrar interação importante

---

## 🔧 TROUBLESHOOTING

### Edge Function `ai-chat-with-tools` não encontrada
**Solução:** Execute o Passo 1 - criar a função no Dashboard

### AI não está chamando tools
**Possíveis causas:**
1. `enable_function_calling` está `false` no nó
2. System message não incentiva uso de tools
3. Modelo não suporta function calling (usar GPT-4o ou Claude 3.5+)

**Solução:** Adicione no `system_message`:
```
"Você tem acesso a ferramentas para executar ações. Use-as sempre que necessário para ajudar o usuário."
```

### Erro: "No active configuration found"
**Causa:** Organização não tem configuração de AI ativa

**Solução:**
1. Vá em `/app/ai-settings`
2. Adicione uma API key (OpenAI ou Claude)
3. Marque como ativa

### Tool execution failed
**Verificar:**
1. Logs em `ai_function_calls_crmecoup` para ver o erro específico
2. Permissões RLS nas tabelas (contacts, deals, etc)
3. Se os dados necessários existem (ex: pipeline_id para create_deal)

---

## 📈 PRÓXIMAS MELHORIAS

### FASE 1: UI para Gerenciar Tools (FEITO ✅)
- ✅ Página `/app/ai-tools` criada
- ✅ Listar tools disponíveis
- ✅ Testar tools individualmente
- ✅ Ver histórico de execuções
- ✅ Estatísticas de uso

### FASE 2: Agent Groups (Multi-Agent)
- [ ] Tabela `ai_agent_groups_crmecoup`
- [ ] Sistema de routing entre agents
- [ ] Cada agent com seu próprio set de tools
- [ ] Coordenação via supervisor agent

### FASE 3: Sequences/Drip Campaigns
- [ ] Tabela `sequences_crmecoup`
- [ ] Steps com delays configuráveis
- [ ] AI pode criar/modificar sequences
- [ ] Enrollment automático em sequences

### FASE 4: Custom Tools
- [ ] UI para criar custom tools
- [ ] Webhook HTTP como backend da tool
- [ ] Validação de schema
- [ ] Testes unitários para tools

---

## ✅ CHECKLIST DE VERIFICAÇÃO

Após deploy, execute:

- [ ] Edge Function `ai-chat-with-tools` deployada
- [ ] Edge Function `automation-executor` atualizada
- [ ] `OPENAI_API_KEY` configurada
- [ ] Criar automação de teste com nó AI Chat
- [ ] Configurar `enable_function_calling: true`
- [ ] Enviar mensagem de teste
- [ ] Verificar logs em `ai_function_calls_crmecoup`
- [ ] Confirmar que AI está chamando tools corretamente
- [ ] Testar com diferentes providers (OpenAI e Claude)

---

## 🎓 EXEMPLO PRÁTICO

### Automação: Qualificação Automática de Leads

**Trigger:** Mensagem nova recebida

**Nó 1 - Condição:** Texto contém "produto", "preço", "orçamento"

**Nó 2 - AI Chat:**
```json
{
  "system_message": "Você é um assistente de qualificação de leads. Seu trabalho é:\n1. Buscar informações do contato\n2. Pesquisar produtos na base de conhecimento\n3. Criar um deal se o lead estiver qualificado\n4. Adicionar tags apropriadas\n\nSempre use as ferramentas disponíveis.",
  "user_message": "Cliente disse: {{message.body}}\n\nQualifique este lead e crie um deal se apropriado.",
  "enable_function_calling": true,
  "enabled_tools": [
    "get_contact_info",
    "search_knowledge_base",
    "create_deal",
    "add_tag"
  ],
  "max_tool_iterations": 5
}
```

**Nó 3 - Enviar Resposta:**
- Template: `{{ai_response}}`

**Resultado esperado:**

1. AI busca info do contato com `get_contact_info`
2. AI busca produtos mencionados com `search_knowledge_base`
3. AI cria deal com `create_deal` (título: "Interesse em [produto]", valor estimado)
4. AI adiciona tag "lead-qualificado" com `add_tag`
5. AI retorna resposta personalizada para o cliente
6. Automação envia a resposta

**Tudo isso acontece em uma única execução do nó AI Chat!**

---

**Pronto!** Com esses passos, seu sistema terá function calling completo, permitindo que a AI execute ações automaticamente durante conversas com clientes.
