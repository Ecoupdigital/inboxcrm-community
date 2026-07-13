# 🚀 Quick Start: Sistema de AI Agents

Guia rápido para colocar o sistema de AI funcionando em 10 minutos.

## 📝 Passo 1: Aplicar Migrations (5 min)

### Via Dashboard do Supabase (Mais Simples)

1. **Acesse o SQL Editor:**
   - URL: https://supabase.com/dashboard/project/YOUR_PROJECT_REF/sql/new

2. **Execute Migration 1 - pgvector:**
   - Copie o conteúdo de: `supabase/migrations/20250122000001_enable_pgvector.sql`
   - Cole no SQL Editor
   - Clique em **Run** (Ctrl/Cmd + Enter)
   - ✅ Aguarde mensagem de sucesso

3. **Execute Migration 2 - AI Infrastructure:**
   - Copie o conteúdo de: `supabase/migrations/20250122000000_ai_agents_infrastructure.sql`
   - Cole no SQL Editor
   - Clique em **Run**
   - ✅ Aguarde mensagem de sucesso (pode demorar 30-60 segundos)

4. **Verifique se funcionou:**
   ```sql
   SELECT table_name
   FROM information_schema.tables
   WHERE table_name LIKE '%ai%crmecoup%'
   ORDER BY table_name;
   ```

   Você deve ver 4 tabelas:
   - `ai_configurations_crmecoup`
   - `ai_conversation_history_crmecoup`
   - `ai_execution_logs_crmecoup`
   - `knowledge_base_crmecoup`

---

## 🔑 Passo 2: Configurar API Key (2 min)

### Obter API Key da OpenAI

1. Acesse: https://platform.openai.com/api-keys
2. Clique em **Create new secret key**
3. Copie a chave (começa com `sk-...`)

### Inserir no Banco de Dados

Execute no SQL Editor (substitua os valores):

```sql
-- IMPORTANTE: Substitua os valores abaixo
INSERT INTO ai_configurations_crmecoup (
  org_id,
  provider,
  api_key_encrypted,
  model_name,
  default_temperature,
  default_max_tokens,
  is_active
) VALUES (
  'SUA_ORG_ID_AQUI',  -- ⚠️ Busque sua org_id na tabela organizations_crmecoup
  'openai',
  'sk-...SUA_API_KEY_AQUI',  -- ⚠️ Sua API key da OpenAI
  'gpt-4o-mini',  -- Modelo mais barato e rápido
  0.7,
  1000,
  true
);
```

**Como encontrar sua org_id:**
```sql
SELECT id, name FROM organizations_crmecoup LIMIT 5;
```

---

## 🚀 Passo 3: Deploy das Edge Functions (3 min)

### Opção A: Via Supabase CLI (Recomendado)

```bash
cd inbox-deal-flow

# Deploy das 3 funções
supabase functions deploy ai-chat-completion
supabase functions deploy ai-embeddings
supabase functions deploy ai-knowledge-search
```

### Opção B: Via Dashboard (Manual)

1. Acesse: https://supabase.com/dashboard/project/YOUR_PROJECT_REF/functions
2. Clique em **Create a new function**
3. Para cada função:
   - Nome: `ai-chat-completion` (depois `ai-embeddings` e `ai-knowledge-search`)
   - Cole o código TypeScript do arquivo `supabase/functions/[nome]/index.ts`
   - Clique em **Deploy**

---

## ✅ Passo 4: Testar (2 min)

### Teste Rápido via cURL

```bash
# Substitua os valores
PROJECT_URL="https://YOUR_PROJECT_REF.supabase.co"
ANON_KEY="seu_anon_key_aqui"
ORG_ID="sua_org_id_aqui"

# Teste AI Chat Completion
curl -X POST "${PROJECT_URL}/functions/v1/ai-chat-completion" \
  -H "Authorization: Bearer ${ANON_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "org_id": "'${ORG_ID}'",
    "provider": "openai",
    "messages": [
      {
        "role": "user",
        "content": "Olá! Como você está?"
      }
    ]
  }'
```

**Resposta esperada:**
```json
{
  "success": true,
  "response": "Olá! Estou bem, obrigado por perguntar...",
  "tokens_used": 25,
  "cost_usd": 0.000375,
  "latency_ms": 1234,
  "provider": "openai",
  "model": "gpt-4o-mini"
}
```

---

## 🎨 Passo 5: Usar no Flow Builder

Agora você pode usar os novos nós AI nas automações:

### 1. **AI Response**
- Arraste o nó "AI Response" da categoria "Inteligência Artificial"
- Configure:
  - Provider: OpenAI
  - System Message: "Você é um assistente de vendas"
  - Temperature: 0.7
  - Maintain Context: ✅

### 2. **AI Intent Detection**
- Detecta automaticamente a intenção do usuário
- Configure as intenções esperadas:
  - "agendar" - Usuário quer agendar
  - "cancelar" - Usuário quer cancelar
  - "informacoes" - Usuário quer informações

### 3. **Knowledge Base Search**
- Busca semântica na base de conhecimento
- Primeiro, adicione documentos:
  ```sql
  -- Via API ou SQL Editor
  INSERT INTO knowledge_base_crmecoup (org_id, title, content, source_type)
  VALUES ('sua_org_id', 'FAQ - Horário', 'Nosso horário é de segunda a sexta, 9h às 18h', 'manual');
  ```
- Depois gere o embedding chamando a API `ai-embeddings`

### 4. **AI Question**
- Faz pergunta e extrai informações
- Exemplo: "Qual é o seu nome?" → extrai para campo `contact.name`

---

## 📊 Monitoramento

### Ver Custos de IA

```sql
SELECT
  DATE(created_at) as data,
  provider,
  COUNT(*) as execucoes,
  SUM(tokens_used) as tokens_totais,
  SUM(cost_usd) as custo_total
FROM ai_execution_logs_crmecoup
WHERE org_id = 'sua_org_id'
  AND created_at > NOW() - INTERVAL '7 days'
GROUP BY DATE(created_at), provider
ORDER BY data DESC;
```

### Ver Histórico de Conversas AI

```sql
SELECT
  c.name as contato,
  LENGTH(ah.messages_json::text) as tamanho_historico,
  ah.token_count,
  ah.cost_usd,
  ah.updated_at
FROM ai_conversation_history_crmecoup ah
JOIN contacts_crmecoup c ON ah.contact_id = c.id
WHERE ah.org_id = 'sua_org_id'
ORDER BY ah.updated_at DESC
LIMIT 10;
```

---

## 🆘 Troubleshooting

### ❌ Erro: "No active OpenAI configuration found"
**Solução:** Execute o Passo 2 para inserir a API key

### ❌ Erro: "relation 'ai_configurations_crmecoup' does not exist"
**Solução:** Execute o Passo 1 para criar as tabelas

### ❌ Erro: "extension 'vector' does not exist"
**Solução:** Execute primeiro a migration `20250122000001_enable_pgvector.sql`

### ❌ Erro: "Invalid API key"
**Solução:** Verifique se a API key da OpenAI está correta em https://platform.openai.com/api-keys

### ❌ Edge Function não responde
**Solução:**
1. Verifique logs: https://supabase.com/dashboard/project/YOUR_PROJECT_REF/logs/edge-functions
2. Confirme se fez deploy: https://supabase.com/dashboard/project/YOUR_PROJECT_REF/functions

---

## 🎯 Próximos Passos

Depois que tudo estiver funcionando:

1. **Adicionar Claude/Gemini** (opcional):
   ```sql
   INSERT INTO ai_configurations_crmecoup (org_id, provider, api_key_encrypted, model_name, is_active)
   VALUES ('sua_org_id', 'claude', 'sk-ant-...', 'claude-3-5-sonnet-20241022', true);
   ```

2. **Popular Base de Conhecimento:**
   - Use a API `ai-embeddings` para gerar embeddings de seus documentos
   - Ou crie uma interface de upload (Sprint 1.3)

3. **Criar Automações Complexas:**
   - Chatbot de suporte com fallback para humano
   - Qualificação automática de leads
   - FAQ inteligente com busca semântica

---

## 📚 Referências

- [Documentação OpenAI](https://platform.openai.com/docs)
- [Documentação Claude](https://docs.anthropic.com)
- [Documentação Gemini](https://ai.google.dev/docs)
- [AI Setup Guide Completo](./AI_SETUP_GUIDE.md)

---

**🎉 Pronto! Seu sistema de AI Agents está configurado!**

Qualquer dúvida, consulte o [AI_SETUP_GUIDE.md](./AI_SETUP_GUIDE.md) para mais detalhes.
