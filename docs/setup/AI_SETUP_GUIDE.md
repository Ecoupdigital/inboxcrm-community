# 🤖 Guia de Setup: Sistema de AI Agents

Este guia explica como configurar e usar o novo sistema de AI Agents no CRM eCoup.

## 📋 Índice

1. [Pré-requisitos](#pré-requisitos)
2. [Aplicar Migrations](#aplicar-migrations)
3. [Deploy das Edge Functions](#deploy-das-edge-functions)
4. [Configurar API Keys](#configurar-api-keys)
5. [Testar o Sistema](#testar-o-sistema)
6. [Uso no Flow Builder](#uso-no-flow-builder)

---

## 1. Pré-requisitos

### APIs Necessárias

Você precisará de pelo menos UMA das seguintes API keys:

- **OpenAI** (recomendado): https://platform.openai.com/api-keys
  - Modelos: GPT-4, GPT-3.5 Turbo
  - Embeddings: text-embedding-ada-002

- **Anthropic Claude**: https://console.anthropic.com/
  - Modelos: Claude 3.5 Sonnet, Claude 3 Opus, Claude 3 Haiku

- **Google Gemini**: https://ai.google.dev/
  - Modelos: Gemini 2.0 Flash, Gemini Pro

### Ferramentas

- Supabase CLI instalado: `npm install -g supabase`
- Acesso ao dashboard do Supabase
- Node.js 18+ (para testar localmente)

---

## 2. Aplicar Migrations

### Opção A: Via Supabase CLI (Recomendado)

```bash
# Navegar para o diretório do projeto
cd inbox-deal-flow

# Login no Supabase (se ainda não estiver logado)
supabase login

# Link ao projeto
supabase link --project-ref YOUR_PROJECT_REFu

# Aplicar migrations
supabase db push
```

### Opção B: Via Dashboard do Supabase

1. Acesse: https://supabase.com/dashboard/project/YOUR_PROJECT_REFu/editor
2. Vá em **SQL Editor** → **New Query**
3. Copie o conteúdo dos arquivos de migration na ordem:
   - `20250122000001_enable_pgvector.sql` (primeiro!)
   - `20250122000000_ai_agents_infrastructure.sql`
4. Execute cada um

### Verificar se as Migrations Foram Aplicadas

```sql
-- Executar no SQL Editor
SELECT table_name
FROM information_schema.tables
WHERE table_name LIKE '%ai%crmecoup%'
ORDER BY table_name;
```

Você deve ver:
- `ai_configurations_crmecoup`
- `ai_conversation_history_crmecoup`
- `ai_execution_logs_crmecoup`
- `knowledge_base_crmecoup`

---

## 3. Deploy das Edge Functions

### Via Supabase CLI

```bash
# Navegar para o diretório do projeto
cd inbox-deal-flow

# Deploy de todas as funções AI
supabase functions deploy ai-chat-completion
supabase functions deploy ai-embeddings
supabase functions deploy ai-knowledge-search
```

### Verificar Deploy

Acesse: https://supabase.com/dashboard/project/YOUR_PROJECT_REFu/functions

Você deve ver as 3 novas funções listadas.

---

## 4. Configurar API Keys

### 4.1. Via SQL (Direto no Banco)

Execute no SQL Editor do Supabase:

```sql
-- Inserir configuração OpenAI (exemplo)
INSERT INTO ai_configurations_crmecoup (
  org_id,
  provider,
  api_key_encrypted,
  model_name,
  default_temperature,
  default_max_tokens,
  is_active
) VALUES (
  'SUA_ORG_ID_AQUI',
  'openai',
  'sk-...', -- Sua API key da OpenAI
  'gpt-4o-mini',
  0.7,
  1000,
  true
);

-- Inserir configuração Claude (opcional)
INSERT INTO ai_configurations_crmecoup (
  org_id,
  provider,
  api_key_encrypted,
  model_name,
  default_temperature,
  default_max_tokens,
  is_active
) VALUES (
  'SUA_ORG_ID_AQUI',
  'claude',
  'sk-ant-...', -- Sua API key do Claude
  'claude-3-5-sonnet-20241022',
  0.7,
  1000,
  true
);

-- Inserir configuração Gemini (opcional)
INSERT INTO ai_configurations_crmecoup (
  org_id,
  provider,
  api_key_encrypted,
  model_name,
  default_temperature,
  default_max_tokens,
  is_active
) VALUES (
  'SUA_ORG_ID_AQUI',
  'gemini',
  'AIza...', -- Sua API key do Gemini
  'gemini-2.0-flash-exp',
  0.7,
  1000,
  true
);
```

### 4.2. Via Interface (Futuro - Sprint 1.4)

Haverá uma interface em **Settings → AI Configuration** para gerenciar as API keys.

---

## 5. Testar o Sistema

### 5.1. Testar Chat Completion

```bash
curl -X POST https://YOUR_PROJECT_REFu.supabase.co/functions/v1/ai-chat-completion \
  -H "Authorization: Bearer SEU_SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "org_id": "SUA_ORG_ID",
    "provider": "openai",
    "messages": [
      {
        "role": "system",
        "content": "Você é um assistente prestativo."
      },
      {
        "role": "user",
        "content": "Olá! Como você está?"
      }
    ]
  }'
```

### 5.2. Testar Embeddings

```bash
curl -X POST https://YOUR_PROJECT_REFu.supabase.co/functions/v1/ai-embeddings \
  -H "Authorization: Bearer SEU_SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "org_id": "SUA_ORG_ID",
    "text": "Este é um texto de teste para gerar embedding.",
    "save_to_knowledge_base": true,
    "title": "Documento de Teste",
    "source_type": "manual"
  }'
```

### 5.3. Testar Busca Semântica

```bash
curl -X POST https://YOUR_PROJECT_REFu.supabase.co/functions/v1/ai-knowledge-search \
  -H "Authorization: Bearer SEU_SUPABASE_ANON_KEY" \
  -H "Content-Type": application/json" \
  -d '{
    "org_id": "SUA_ORG_ID",
    "query": "Como funciona a busca?",
    "match_threshold": 0.7,
    "match_count": 5
  }'
```

---

## 6. Uso no Flow Builder

### Tipos de Nós AI Disponíveis (Sprint 1.2)

#### 1. **AI Response Node** (`ai_chat`)

Envia uma mensagem para o AI e recebe uma resposta.

**Configuração:**
- Provider: openai | claude | gemini
- Model: (opcional, usa default da config)
- System Message: Instrução base para o AI
- Temperature: 0-2 (aleatoriedade)
- Max Tokens: limite de resposta
- Maintain Context: manter histórico da conversa

**Input:**
- `user_message`: Mensagem do usuário (do contexto)

**Output:**
- `ai_response`: Resposta do AI (salva em variável)

#### 2. **AI Intent Detection Node** (`ai_intent`)

Detecta a intenção do usuário a partir da mensagem.

**Configuração:**
- Intents List: Array de intenções esperadas
  - Exemplo: ["agendar_consulta", "cancelar_agendamento", "informacoes"]

**Input:**
- `user_message`: Mensagem do usuário

**Output:**
- `detected_intent`: Intenção detectada
- `confidence_score`: Confiança (0-1)

**Conexões Condicionais:**
- Cada intent pode ter uma saída específica

#### 3. **Knowledge Base Search Node** (`ai_knowledge_search`)

Busca informações relevantes na base de conhecimento.

**Configuração:**
- Match Threshold: 0-1 (similaridade mínima)
- Top K Results: Quantidade de resultados

**Input:**
- `query`: Pergunta do usuário

**Output:**
- `relevant_documents`: Array de documentos encontrados
- `best_match_content`: Conteúdo do documento mais relevante

#### 4. **AI Question Node** (`ai_question`)

Aguarda resposta do usuário e processa com AI.

**Configuração:**
- Question Text: Pergunta a fazer
- Extract Fields: Campos a extrair da resposta
  - Exemplo: ["nome", "email", "telefone"]
- Save to Custom Fields: Mapear para campos do contato

**Fluxo:**
1. Envia pergunta ao usuário
2. Aguarda resposta
3. Usa AI para extrair informações
4. Salva nos custom fields do contato

---

## 7. Exemplos de Automações

### Exemplo 1: Chatbot de Suporte com AI

```
[Trigger: New Message]
  ↓
[AI Intent Detection]
  - Intent: "duvida_tecnica" → [Knowledge Base Search] → [AI Response]
  - Intent: "falar_com_humano" → [Handoff to Agent]
  - Intent: "outros" → [AI Response (generic)]
```

### Exemplo 2: Qualificação de Leads com AI

```
[Trigger: New Contact]
  ↓
[AI Question: "Qual é o seu interesse principal?"]
  ↓
[AI Response: Gerar resposta personalizada baseada no interesse]
  ↓
[Create Deal] com informações extraídas
```

### Exemplo 3: FAQ Automatizado

```
[Trigger: New Message]
  ↓
[Knowledge Base Search: query = user_message]
  ↓
[Condition: similarity > 0.8]
  - TRUE → [Send Message: best_match_content]
  - FALSE → [AI Response: gerar resposta customizada]
```

---

## 8. Monitoramento e Custos

### Dashboard de Custos (Sprint 1.4)

Em **Settings → AI Configuration**, você terá acesso a:

- Tokens usados por dia/semana/mês
- Custo total por provider
- Custo por automação
- Logs de execução detalhados

### Consultar Logs Manualmente

```sql
-- Ver execuções AI das últimas 24h
SELECT
  provider,
  model,
  COUNT(*) as executions,
  SUM(tokens_used) as total_tokens,
  SUM(cost_usd) as total_cost,
  AVG(latency_ms) as avg_latency
FROM ai_execution_logs_crmecoup
WHERE created_at > NOW() - INTERVAL '24 hours'
  AND org_id = 'SUA_ORG_ID'
GROUP BY provider, model
ORDER BY total_cost DESC;
```

---

## 9. Troubleshooting

### Erro: "No active configuration found"

**Solução:** Certifique-se de ter inserido a configuração de AI no banco de dados (passo 4).

### Erro: "OpenAI API error: Invalid API key"

**Solução:** Verifique se a API key está correta e ativa em https://platform.openai.com/api-keys

### Erro: "Extension vector does not exist"

**Solução:** Execute a migration `20250122000001_enable_pgvector.sql` primeiro.

### Embeddings não funcionam

**Solução:** Verifique se pgvector está habilitado:
```sql
SELECT * FROM pg_extension WHERE extname = 'vector';
```

---

## 10. Roadmap

### Sprint 1.2 (Em Progresso)
- [ ] Novos tipos de nós AI no Flow Builder
- [ ] Componentes visuais para configuração de nós AI

### Sprint 1.3 (Próximo)
- [ ] Página de gestão de Base de Conhecimento
- [ ] Upload de arquivos (PDF, TXT, DOCX)
- [ ] Import de URLs (web scraping)

### Sprint 1.4 (Futuro)
- [ ] Interface de configuração AI em Settings
- [ ] Dashboard de custos e uso
- [ ] Sistema de alertas de limite de gasto

---

## 📞 Suporte

Para dúvidas ou problemas:
1. Verifique os logs no Supabase Dashboard
2. Consulte a tabela `ai_execution_logs_crmecoup`
3. Verifique a documentação das APIs:
   - OpenAI: https://platform.openai.com/docs
   - Claude: https://docs.anthropic.com
   - Gemini: https://ai.google.dev/docs
