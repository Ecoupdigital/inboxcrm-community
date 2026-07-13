# 🚀 GUIA RÁPIDO - TESTAR AI FUNCTION CALLING

## ⚡ SETUP RÁPIDO (5 minutos)

### 1. Deploy das Edge Functions

**No Supabase Dashboard:**

1. Vá em **Edge Functions**
2. Clique em **"Create a new function"**
3. Nome: `ai-chat-with-tools`
4. Cole o código de: `supabase/functions/ai-chat-with-tools/index.ts`
5. Clique em **Deploy**

6. Encontre a função **`automation-executor`** existente
7. Substitua o código pelo arquivo atualizado: `supabase/functions/automation-executor/index.ts`
8. Clique em **Deploy**

### 2. Verificar Variável de Ambiente

1. **Project Settings** > **Edge Functions**
2. Verifique se existe: `OPENAI_API_KEY`
3. Se não existir, adicione: `sk-...` (sua chave OpenAI)

---

## 🧪 TESTE 1: Testar Tool Individual (Mais Rápido)

### Via Interface `/app/ai-tools`

1. Acesse: `http://localhost:5173/app/ai-tools`
2. Encontre a tool **"get_contact_info"**
3. Clique em **"Test"**
4. No dialog, cole este JSON:

```json
{
  "contact_id": "cole-aqui-um-id-real-de-contato"
}
```

5. Clique em **"Execute Tool"**
6. Aguarde resultado

**Resultado esperado:**
```json
{
  "success": true,
  "result": {
    "id": "...",
    "name": "João Silva",
    "phone": "5511999999999",
    "email": "joao@example.com",
    ...
  }
}
```

**Se funcionar:** ✅ Tools estão operacionais!

---

## 🧪 TESTE 2: AI Chamando Tools Automaticamente

### Criar Automação de Teste

1. Vá em **Automações** > **Criar Nova**
2. Nome: "Teste AI Function Calling"
3. Trigger: **Manual** (para teste controlado)

### Configurar Fluxo:

**Nó 1: Trigger Manual**
- Tipo: Manual Trigger
- Deixe padrão

**Nó 2: AI Chat**
- Tipo: Action > AI Chat
- Configuração:

```json
{
  "system_message": "Você é um assistente que tem acesso a ferramentas. Use a ferramenta get_contact_info para buscar informações de contatos quando solicitado.",
  "user_message": "Busque informações do contato com ID: [COLE_UM_ID_REAL_AQUI]",
  "enable_function_calling": true,
  "enabled_tools": ["get_contact_info"],
  "save_response_to": "ai_response",
  "max_tool_iterations": 3,
  "temperature": 0.7,
  "max_tokens": 500
}
```

**Substitua `[COLE_UM_ID_REAL_AQUI]` por um UUID de contato real do seu banco.**

**Nó 3: Nota (para ver resultado)**
- Tipo: Utility > Note
- Texto: `{{ai_response}}`

### Executar:

1. Salve a automação
2. Ative a automação
3. Clique em **"Run Manual"** ou dispare via trigger
4. Aguarde execução

### Verificar Resultado:

**No Dashboard de Execuções:**
1. Vá em **Automações** > Encontre sua automação
2. Clique em **"Executions"**
3. Abra a última execução
4. Veja logs do nó AI Chat

**Você deve ver:**
- Status: Completed
- Output contendo:
  - `ai_response`: Texto gerado pela AI com os dados do contato
  - `tool_calls`: Array com 1 item (get_contact_info)
  - `total_tokens`: Número de tokens usados
  - `iterations`: 2 (1ª chamada com tool_call, 2ª com resposta final)

**No Banco de Dados:**

Execute no SQL Editor:
```sql
SELECT
  function_name,
  arguments,
  result,
  status,
  duration_ms,
  created_at
FROM ai_function_calls_crmecoup
ORDER BY created_at DESC
LIMIT 5;
```

**Resultado esperado:**
```
function_name: get_contact_info
arguments: {"contact_id": "..."}
result: {"id": "...", "name": "...", ...}
status: success
duration_ms: 150
```

---

## 🧪 TESTE 3: Multiple Tool Calls (Avançado)

### Cenário Real: Qualificar Lead

**Objetivo:** AI deve:
1. Buscar informações do contato
2. Criar um deal
3. Adicionar tag "lead-qualificado"

### Configuração do Nó AI Chat:

```json
{
  "system_message": "Você é um assistente de qualificação de leads.\n\nFerramentas disponíveis:\n- get_contact_info: Busca dados do contato\n- create_deal: Cria um negócio/oportunidade\n- add_tag: Adiciona tag ao contato\n\nSempre execute nesta ordem:\n1. Busque informações do contato\n2. Crie um deal com título 'Lead Qualificado - [Nome]'\n3. Adicione a tag 'lead-qualificado'\n4. Confirme as ações realizadas",
  "user_message": "Qualifique o contato com ID: [COLE_ID_REAL] e crie um deal de R$ 5000",
  "enable_function_calling": true,
  "enabled_tools": [
    "get_contact_info",
    "create_deal",
    "add_tag"
  ],
  "max_tool_iterations": 5,
  "temperature": 0.3
}
```

### Resultado Esperado:

**No output do nó:**
```json
{
  "ai_response": "Concluí a qualificação do lead João Silva:\n1. ✅ Dados do contato obtidos\n2. ✅ Deal criado com valor de R$ 5.000\n3. ✅ Tag 'lead-qualificado' adicionada\n\nO lead está pronto para acompanhamento comercial.",
  "tool_calls": [
    {
      "tool": "get_contact_info",
      "success": true,
      "result": { ... }
    },
    {
      "tool": "create_deal",
      "success": true,
      "result": { "id": "...", "title": "Lead Qualificado - João Silva" }
    },
    {
      "tool": "add_tag",
      "success": true,
      "result": { "tags": ["lead-qualificado"] }
    }
  ],
  "iterations": 4
}
```

**No Banco:**
```sql
SELECT COUNT(*) FROM ai_function_calls_crmecoup
WHERE execution_id = '[ID_DA_EXECUCAO]';
-- Deve retornar: 3
```

---

## 🧪 TESTE 4: Knowledge Base Integration

### Preparação:

1. Vá em **`/app/knowledge-base`**
2. Clique em **"Upload File"**
3. Upload de um arquivo TXT com conteúdo:

```
Produto: CRM Ecoup
Preço: R$ 297/mês
Funcionalidades:
- Gestão de contatos
- Automações com IA
- Integração WhatsApp e Instagram
- Pipeline de vendas
- Base de conhecimento
```

4. Aguarde processamento (embedding)

### Configurar Automação:

**Nó AI Chat:**
```json
{
  "system_message": "Você é um assistente de vendas. Use a ferramenta search_knowledge_base para buscar informações sobre produtos quando perguntado.",
  "user_message": "Qual o preço do CRM Ecoup e quais funcionalidades ele tem?",
  "enable_function_calling": true,
  "enabled_tools": ["search_knowledge_base"],
  "max_tool_iterations": 3
}
```

### Resultado Esperado:

**AI deve:**
1. Chamar `search_knowledge_base` com query: "preço CRM Ecoup funcionalidades"
2. Receber resultado da busca semântica
3. Formular resposta baseada no documento:

```
"O CRM Ecoup custa R$ 297/mês e inclui as seguintes funcionalidades:
- Gestão de contatos
- Automações com IA
- Integração WhatsApp e Instagram
- Pipeline de vendas
- Base de conhecimento"
```

---

## 🐛 TROUBLESHOOTING

### Erro: "Edge Function not found: ai-chat-with-tools"
**Causa:** Função não foi deployada
**Solução:** Execute Passo 1 do Setup Rápido

### Erro: "No active configuration found"
**Causa:** Nenhuma API key de AI configurada
**Solução:**
1. Vá em `/app/ai-settings`
2. Adicione sua API key da OpenAI
3. Clique em "Save"
4. Verifique se está marcada como "Active"

### AI não está chamando tools
**Possíveis causas:**

1. **`enable_function_calling` está false**
   - Verifique config do nó AI Chat
   - Mude para `true`

2. **System message não incentiva uso de tools**
   - Adicione instruções claras:
   ```
   "Você tem acesso às seguintes ferramentas: [lista]. Use-as sempre que necessário."
   ```

3. **Modelo não suporta function calling**
   - OpenAI: Use GPT-4, GPT-4o ou GPT-3.5-turbo
   - Claude: Use Claude 3.5 Sonnet
   - Gemini: Não suportado ainda

### Tool execution failed
**Verificar logs:**

```sql
SELECT
  function_name,
  error_message,
  error_details,
  arguments
FROM ai_function_calls_crmecoup
WHERE status = 'failed'
ORDER BY created_at DESC
LIMIT 10;
```

**Causas comuns:**
- Contact ID inválido
- Pipeline não existe (create_deal)
- Permissões RLS (verificar se usuário tem acesso à org)

### Timeout na execução
**Causa:** Muitas iterações de tools
**Solução:** Reduzir `max_tool_iterations` para 3

---

## 📊 MONITORAMENTO

### Dashboard de Tools

**Acesse:** `/app/ai-tools`

**O que ver:**
- **Total de Tools:** Deve mostrar 19
- **Total de Execuções:** Aumenta a cada teste
- **Tool mais usada:** Aparece após alguns testes
- **Últimas Execuções:** Lista com status, duração, argumentos

### Queries Úteis

**Ver execuções de hoje:**
```sql
SELECT
  function_name,
  status,
  COUNT(*) as total,
  AVG(duration_ms) as avg_duration_ms
FROM ai_function_calls_crmecoup
WHERE created_at >= CURRENT_DATE
GROUP BY function_name, status
ORDER BY total DESC;
```

**Ver custos por provider:**
```sql
SELECT
  provider,
  COUNT(*) as calls,
  SUM(cost_usd) as total_cost,
  AVG(cost_usd) as avg_cost
FROM ai_execution_logs_crmecoup
WHERE created_at >= CURRENT_DATE
GROUP BY provider;
```

**Ver tools mais lentas:**
```sql
SELECT
  function_name,
  AVG(duration_ms) as avg_duration,
  MAX(duration_ms) as max_duration,
  COUNT(*) as executions
FROM ai_function_calls_crmecoup
WHERE status = 'success'
GROUP BY function_name
ORDER BY avg_duration DESC;
```

---

## ✅ CHECKLIST DE SUCESSO

Após executar os testes, você deve ter:

- [ ] Edge Function `ai-chat-with-tools` deployada
- [ ] Edge Function `automation-executor` atualizada
- [ ] Teste 1 passou (tool individual via UI)
- [ ] Teste 2 passou (AI chamou 1 tool)
- [ ] Teste 3 passou (AI chamou 3 tools em sequência)
- [ ] Teste 4 passou (busca em knowledge base)
- [ ] Logs aparecendo em `ai_function_calls_crmecoup`
- [ ] Dashboard `/app/ai-tools` mostrando estatísticas
- [ ] Custos sendo calculados corretamente

**Se todos os itens estiverem marcados:** 🎉 **Sistema totalmente funcional!**

---

## 🎯 PRÓXIMO PASSO

Agora que o sistema está funcionando, você pode:

1. **Criar automações reais** com AI function calling
2. **Conectar a triggers** (mensagem recebida, novo contato, etc)
3. **Implementar Agent Groups** (próxima fase)
4. **Adicionar custom tools** via webhook

**Consulte:** `PROXIMOS_PASSOS_AI_TOOLS.md` para mais detalhes.
