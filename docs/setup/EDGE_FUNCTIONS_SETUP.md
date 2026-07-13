# Edge Functions - Guia de Setup

## Estrutura de Diretórios

```
supabase/
├── functions/
│   ├── _shared/                          # Arquivos compartilhados entre functions
│   │   └── ai-tools/
│   │       ├── tool-definitions.ts       # Definições dos 20 tools
│   │       └── tool-executor.ts          # Executor de tools
│   │
│   ├── ai-chat-completion/               # ✅ JÁ EXISTE
│   │   └── index.ts                      # Precisa ser ATUALIZADO
│   │
│   ├── ai-embeddings/                    # ✅ JÁ EXISTE
│   │   └── index.ts
│   │
│   └── ai-knowledge-search/              # ✅ JÁ EXISTE
│       └── index.ts
│
└── migrations/
    ├── 20250122000000_ai_agents_infrastructure.sql    # ✅ APLICADA
    ├── 20250122000001_enable_pgvector.sql             # ✅ APLICADA
    └── 20250122000002_ai_tools_infrastructure.sql     # ⚠️  APLICAR AGORA
```

## Arquivos Compartilhados (_shared)

### Por que usar `_shared`?

Edge Functions no Supabase **não podem importar arquivos de outras functions**.

Por exemplo, isso **NÃO funciona**:
```typescript
// ❌ ERRO - não pode importar de outra function
import { executeTool } from '../ai-tools/tool-executor.ts';
```

A solução é usar a pasta `_shared`:
```typescript
// ✅ CORRETO
import { executeTool } from '../_shared/ai-tools/tool-executor.ts';
```

### Arquivos em `_shared/ai-tools/`

#### 1. `tool-definitions.ts`
- Contém as definições dos 20 tools (CRM, Communication, Tasks, etc.)
- Exporta interfaces e funções auxiliares
- Usado por `ai-chat-completion` para passar tools às LLMs

**Principais exports:**
```typescript
export const ALL_TOOLS: ToolDefinition[]
export const CRM_TOOLS: ToolDefinition[]
export const COMMUNICATION_TOOLS: ToolDefinition[]
export const TASK_TOOLS: ToolDefinition[]
// etc...

export function getToolByName(name: string): ToolDefinition | undefined
export function getToolsForProvider(tools: ToolDefinition[], provider: 'openai' | 'claude' | 'gemini')
```

#### 2. `tool-executor.ts`
- Implementa a lógica de execução de cada tool
- Interage com o banco de dados Supabase
- Retorna resultados estruturados

**Principal função:**
```typescript
export async function executeTool(
  supabase: SupabaseClient,
  orgId: string,
  toolName: string,
  params: any
): Promise<ToolExecutionResult>
```

---

## Edge Functions que Usam os Tools

### 1. `ai-chat-completion` (PRECISA SER ATUALIZADO)

**Status:** 🟡 Função existe mas precisa adicionar suporte a function calling

**O que precisa ser feito:**
1. Importar `tool-definitions.ts` e `tool-executor.ts`
2. Adicionar parâmetro `enabled_tools` no request
3. Buscar tools habilitados de `ai_configurations_crmecoup.enabled_tools`
4. Converter tools para formato do provider (OpenAI/Claude/Gemini)
5. Enviar tools na primeira chamada ao LLM
6. Detectar se LLM quer usar tools (`tool_calls`, `tool_use`, `functionCall`)
7. Executar tools usando `tool-executor`
8. Fazer segunda chamada ao LLM com resultados
9. Retornar resposta final

**Imports necessários:**
```typescript
import { ALL_TOOLS, getToolByName, getToolsForProvider } from '../_shared/ai-tools/tool-definitions.ts';
import { executeTool } from '../_shared/ai-tools/tool-executor.ts';
```

---

## Como as Edge Functions São Executadas

### Opção 1: Desenvolvimento Local (Supabase CLI)

```bash
# Terminal 1: Start Supabase
supabase start

# Terminal 2: Servir uma function específica
supabase functions serve ai-chat-completion --env-file .env.local

# Terminal 3: Testar
curl -i --location --request POST 'http://localhost:54321/functions/v1/ai-chat-completion' \
  --header 'Authorization: Bearer ANON_KEY' \
  --header 'Content-Type: application/json' \
  --data '{"org_id":"...","provider":"openai","messages":[...]}'
```

### Opção 2: Deploy para Supabase Cloud

```bash
# Deploy de uma function específica
supabase functions deploy ai-chat-completion

# Deploy de todas as functions
supabase functions deploy
```

Após deploy, a function fica disponível em:
```
https://YOUR_PROJECT_REF.supabase.co/functions/v1/ai-chat-completion
```

### Opção 3: Chamada via SDK (Frontend)

```typescript
const { data, error } = await supabase.functions.invoke('ai-chat-completion', {
  body: {
    org_id: selectedOrganization.id,
    provider: 'openai',
    messages: [
      { role: 'user', content: 'Qual o status do meu pedido?' }
    ],
    enabled_tools: ['get_contact_info', 'list_contact_deals'],
  },
});
```

---

## Diferença: Migration vs Edge Function

### Migration (SQL)
- **O que é:** Script SQL executado UMA vez no banco de dados
- **Onde executar:** Supabase Dashboard → SQL Editor
- **Quando executar:** Ao criar/modificar tabelas, colunas, índices, policies
- **Exemplo:** `20250122000002_ai_tools_infrastructure.sql`
- **Resultado:** Cria tabelas `ai_tool_executions_crmecoup`, etc.

### Edge Function (TypeScript/Deno)
- **O que é:** Função serverless executada SEMPRE que for chamada
- **Onde executar:** Deploy via `supabase functions deploy`
- **Quando executar:** Lógica de negócio, APIs, processamento
- **Exemplo:** `ai-chat-completion/index.ts`
- **Resultado:** API endpoint disponível para frontend chamar

---

## Fluxo Completo de Uso

### 1. Setup Inicial (Fazer UMA vez)

```bash
# 1. Aplicar migration no Supabase Dashboard
# Copiar conteúdo de: supabase/migrations/20250122000002_ai_tools_infrastructure.sql
# Colar em: Supabase Dashboard → SQL Editor → Executar

# 2. (Opcional) Testar functions localmente
supabase start
supabase functions serve ai-chat-completion

# 3. Deploy functions para production
supabase functions deploy ai-chat-completion
```

### 2. Uso no Frontend

```typescript
// 1. Configurar provider (feito uma vez por org)
// Página: /app/ai-settings
// Usuário adiciona API key, seleciona tools habilitados

// 2. Criar automação com AI Agent
// Página: /app/automations
// Adicionar nó "AI Agent com Tools"
// Sistema chama ai-chat-completion automaticamente

// 3. IA usa tools automaticamente
// LLM decide: "Preciso buscar info do contato"
// Edge Function executa: get_contact_info
// LLM responde: "Seu pedido está..."
```

---

## Próximos Passos

### ✅ Já Feito
1. ✅ Migration criada: `20250122000002_ai_tools_infrastructure.sql`
2. ✅ Arquivos compartilhados criados em `_shared/ai-tools/`
3. ✅ 20 tools definidos em `tool-definitions.ts`
4. ✅ Executor implementado em `tool-executor.ts`

### 🚧 Próximo (VOCÊ PRECISA FAZER)
1. **Aplicar migration no Supabase Dashboard**
   - Copiar SQL de `20250122000002_ai_tools_infrastructure.sql`
   - Executar no SQL Editor

2. **Eu vou atualizar `ai-chat-completion/index.ts`**
   - Adicionar imports dos arquivos shared
   - Implementar lógica de function calling
   - Detectar e executar tool calls

3. **Testar function calling**
   - Via Postman ou curl
   - Verificar logs de tool executions

4. **Criar UI no frontend**
   - Nó `ai_agent_with_tools` no automation builder
   - Interface para selecionar tools habilitados
   - Dashboard de tool executions

---

## Troubleshooting

### Erro: "Cannot import from ../ai-tools/"
**Causa:** Tentou importar de outra function diretamente
**Solução:** Use `../_shared/ai-tools/` ao invés

### Erro: "Function not found"
**Causa:** Function não foi deployada
**Solução:** `supabase functions deploy FUNCTION_NAME`

### Erro: "Table ai_tool_executions_crmecoup does not exist"
**Causa:** Migration não foi aplicada
**Solução:** Execute a migration no SQL Editor

### Erro: "Column enabled_tools does not exist"
**Causa:** Migration não foi aplicada completamente
**Solução:** Re-execute a migration ou adicione a coluna manualmente

---

## Comandos Úteis

```bash
# Listar functions
supabase functions list

# Ver logs de uma function
supabase functions logs ai-chat-completion

# Deletar function
supabase functions delete FUNCTION_NAME

# Servir todas as functions localmente
supabase functions serve

# Deploy de todas as functions
supabase functions deploy
```

---

## Resumo para Você

**Você precisa:**
1. ✅ Copiar o SQL da migration e executar no Supabase Dashboard
2. ✅ Avisar quando terminar
3. ✅ Eu vou atualizar o `ai-chat-completion/index.ts` para usar os tools

**As Edge Functions já existem e são deployadas automaticamente quando você faz push para o Git (se configurado) ou manualmente via CLI.**

**Os arquivos em `_shared/` são apenas bibliotecas que as Edge Functions importam - não são deployadas separadamente.**

Pronto para continuar? 🚀
