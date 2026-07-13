# 📋 INSTRUÇÕES DE IMPLEMENTAÇÃO - AI FUNCTION CALLING

## ✅ Arquivos Criados no Código

Os seguintes arquivos foram criados e estão prontos:

### Migrations SQL (3 arquivos)
1. `supabase/migrations/20250125000000_ai_function_calling.sql` - Tabelas e 19 AI Tools
2. `supabase/migrations/20250125000001_storage_knowledge_base.sql` - Storage bucket
3. `supabase/migrations/20250125000002_helper_functions.sql` - Funções auxiliares

### Edge Functions (2 arquivos)
1. `supabase/functions/process-document/index.ts` - Processa PDFs e TXT
2. `supabase/functions/ai-function-executor/index.ts` - Executa AI Tools

### Frontend (já estava pronto)
- `src/pages/app/KnowledgeBase.tsx` - Interface da Base de Conhecimento (atualizado)
- `src/pages/app/AISettings.tsx` - Configurações de AI

---

## 🚀 PASSO A PASSO - EXECUTAR NO SUPABASE

### PASSO 1: Executar Migrations SQL

Vá em **SQL Editor** no Dashboard do Supabase e execute **nessa ordem**:

#### 1.1. Primeira Migration (AI Function Calling)
```sql
-- Cole TODO o conteúdo de:
-- supabase/migrations/20250125000000_ai_function_calling.sql
```

Isso vai criar:
- ✅ Tabela `ai_tools_crmecoup` (19 tools padrão)
- ✅ Tabela `ai_function_calls_crmecoup` (logs)
- ✅ Tabela `ai_tool_executions_crmecoup` (histórico)
- ✅ Atualizar `ai_configurations_crmecoup`

#### 1.2. Segunda Migration (Storage)
```sql
-- Cole TODO o conteúdo de:
-- supabase/migrations/20250125000001_storage_knowledge_base.sql
```

Isso vai criar:
- ✅ Bucket `knowledge-base-files`
- ✅ Políticas de acesso RLS

#### 1.3. Terceira Migration (Helper Functions)
```sql
-- Cole TODO o conteúdo de:
-- supabase/migrations/20250125000002_helper_functions.sql
```

Isso vai criar:
- ✅ Função `increment_tool_execution`

---

### PASSO 2: Criar Edge Functions

#### 2.1. Criar `process-document`

1. Vá em **Edge Functions** no Dashboard
2. Clique em **"New Function"**
3. Nome: `process-document`
4. Cole o código de: `supabase/functions/process-document/index.ts`
5. Deploy

#### 2.2. Criar `ai-function-executor`

1. Ainda em **Edge Functions**
2. Clique em **"New Function"**
3. Nome: `ai-function-executor`
4. Cole o código de: `supabase/functions/ai-function-executor/index.ts`
5. Deploy

---

### PASSO 3: Configurar Variável de Ambiente

1. Vá em **Project Settings** > **Edge Functions**
2. Clique em **"Add new secret"**
3. Nome: `OPENAI_API_KEY`
4. Valor: `sk-...` (sua chave da OpenAI)
5. Salve

> ⚠️ **IMPORTANTE:** Sem essa chave, o upload de arquivos e embeddings não funcionarão!

---

## ✅ VERIFICAÇÃO - TESTAR SE FUNCIONOU

### Teste 1: Verificar Tables
Execute no SQL Editor:
```sql
SELECT COUNT(*) FROM ai_tools_crmecoup;
-- Deve retornar 19 * número de organizações

SELECT name, category FROM ai_tools_crmecoup
WHERE is_system_tool = true
LIMIT 10;
-- Deve listar: get_contact_info, update_contact, create_deal, etc.
```

### Teste 2: Verificar Storage Bucket
Execute no SQL Editor:
```sql
SELECT * FROM storage.buckets WHERE id = 'knowledge-base-files';
-- Deve retornar 1 linha com public = true
```

### Teste 3: Verificar Edge Functions
No terminal local:
```bash
curl https://SEU_PROJETO.supabase.co/functions/v1/process-document
# Deve retornar erro de CORS ou 400 (isso é esperado, significa que está ativa)
```

---

## 🎯 FUNCIONALIDADES DISPONÍVEIS APÓS IMPLEMENTAÇÃO

### 1. Base de Conhecimento (COMPLETO)
- ✅ Upload manual de documentos
- ✅ Upload de arquivos TXT (funciona)
- ✅ Upload de arquivos PDF (placeholder - texto será: "PDF com X páginas")
- ✅ Busca semântica com embeddings
- ✅ Interface completa em `/app/knowledge-base`

### 2. AI Settings (COMPLETO)
- ✅ Adicionar API keys (OpenAI, Claude, Gemini)
- ✅ Buscar modelos disponíveis automaticamente
- ✅ Ativar/desativar providers
- ✅ Interface completa em `/app/ai-settings`

### 3. AI Function Calling (80% COMPLETO)
- ✅ 19 AI Tools criadas:
  - **CRM:** 8 tools (get_contact_info, create_deal, etc)
  - **Communication:** 3 tools (send_message, schedule_message, etc)
  - **Task:** 5 tools (create_task, check_availability, etc)
  - **Automation:** 3 tools (trigger_automation, search_knowledge_base, etc)
- ✅ Edge Function executora (`ai-function-executor`)
- ✅ Sistema de logs (`ai_function_calls_crmecoup`)
- ⚠️ **FALTA:** Integrar com automation-executor (próximo passo)

---

## 📝 O QUE AINDA FALTA IMPLEMENTAR

### Prioridade ALTA (Próximos passos)
1. **Atualizar `automation-executor`** para chamar `ai-function-executor`
2. **Criar nós AI no flow builder** (ai_chat com function calling)
3. **Página de gerenciamento de AI Tools** (listar, editar, criar custom)

### Prioridade MÉDIA
4. **Melhorar extração de PDF** (usar biblioteca melhor que pdf-lib)
5. **Implementar upload de DOCX**
6. **Implementar import de URLs** (web scraping)

### Prioridade BAIXA
7. **Dashboard de custos AI** (já tem tabela, falta UI)
8. **Sistema de Tasks completo** (tabela + CRUD)
9. **Sistema de Meetings/Calendar** (tabela + CRUD)

---

## 🔧 TROUBLESHOOTING

### Erro: "relation ai_tools_crmecoup does not exist"
**Solução:** Execute a migration `20250125000000_ai_function_calling.sql`

### Erro: "OPENAI_API_KEY não configurada"
**Solução:** Configure a variável de ambiente nas Edge Functions (Passo 3)

### Erro: "bucket knowledge-base-files does not exist"
**Solução:** Execute a migration `20250125000001_storage_knowledge_base.sql`

### Upload de PDF não extrai texto
**Esperado:** Por enquanto, PDFs retornam placeholder. Para produção, precisa implementar biblioteca de OCR/parsing.

---

## 📊 ESTATÍSTICAS DO QUE FOI IMPLEMENTADO

### Migrations SQL
- ✅ 3 arquivos criados
- ✅ 3 tabelas novas
- ✅ 19 AI Tools inseridas
- ✅ 1 storage bucket
- ✅ 8 políticas RLS
- ✅ 1 função auxiliar

### Edge Functions
- ✅ 2 funções criadas
- ✅ ~400 linhas de código TypeScript

### Frontend
- ✅ 1 página atualizada (KnowledgeBase)
- ✅ 1 página já existente (AISettings)

### Total de Linhas de Código
- **SQL:** ~850 linhas
- **TypeScript:** ~400 linhas
- **Total:** ~1.250 linhas

---

## 🎯 PRÓXIMA SESSÃO

Na próxima sessão, vamos implementar:

1. **Integração completa com automation-executor**
   - Nós AI conseguirão chamar tools dinamicamente
   - Function calling funcionará em automações

2. **UI para gerenciar AI Tools**
   - Página `/app/ai-tools`
   - Criar tools customizadas
   - Ver estatísticas de uso

3. **Testes end-to-end**
   - Testar fluxo completo: mensagem → automação → AI call → tool execution → resposta

---

## ✅ CHECKLIST FINAL

Execute essas verificações:

- [ ] Migration 1 executada sem erros
- [ ] Migration 2 executada sem erros
- [ ] Migration 3 executada sem erros
- [ ] Edge Function `process-document` deployada
- [ ] Edge Function `ai-function-executor` deployada
- [ ] Variável `OPENAI_API_KEY` configurada
- [ ] Bucket `knowledge-base-files` criado
- [ ] Página `/app/knowledge-base` carrega sem erros
- [ ] Página `/app/ai-settings` carrega sem erros
- [ ] Consegue adicionar documento manual na Base de Conhecimento
- [ ] Consegue adicionar API key no AI Settings

---

**IMPORTANTE:** Execute os passos NA ORDEM descrita. Se encontrar algum erro, consulte a seção de Troubleshooting.

Dúvidas? Verifique os arquivos criados no diretório do projeto.
