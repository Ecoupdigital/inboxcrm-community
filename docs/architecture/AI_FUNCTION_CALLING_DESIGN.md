# AI Function Calling / Tools - Design Document

## Overview

Function Calling (também chamado de Tool Use) permite que os LLMs executem ações específicas durante uma conversa, como:
- Buscar dados do CRM
- Atualizar status de deals
- Criar tarefas
- Enviar mensagens
- Agendar follow-ups
- Executar ações de automação

## Como Funciona nos 3 Provedores

### OpenAI - Function Calling
```json
{
  "model": "gpt-4o-mini",
  "messages": [...],
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "get_contact_info",
        "description": "Busca informações de um contato",
        "parameters": {
          "type": "object",
          "properties": {
            "contact_id": {
              "type": "string",
              "description": "ID do contato"
            }
          },
          "required": ["contact_id"]
        }
      }
    }
  ],
  "tool_choice": "auto"
}
```

**Response quando IA decide chamar função:**
```json
{
  "choices": [{
    "message": {
      "role": "assistant",
      "content": null,
      "tool_calls": [{
        "id": "call_abc123",
        "type": "function",
        "function": {
          "name": "get_contact_info",
          "arguments": "{\"contact_id\": \"123\"}"
        }
      }]
    },
    "finish_reason": "tool_calls"
  }]
}
```

### Claude - Tool Use
```json
{
  "model": "claude-3-5-sonnet-20241022",
  "messages": [...],
  "tools": [
    {
      "name": "get_contact_info",
      "description": "Busca informações de um contato",
      "input_schema": {
        "type": "object",
        "properties": {
          "contact_id": {
            "type": "string",
            "description": "ID do contato"
          }
        },
        "required": ["contact_id"]
      }
    }
  ]
}
```

**Response quando IA decide usar tool:**
```json
{
  "content": [{
    "type": "tool_use",
    "id": "toolu_abc123",
    "name": "get_contact_info",
    "input": {
      "contact_id": "123"
    }
  }],
  "stop_reason": "tool_use"
}
```

### Gemini - Function Calling
```json
{
  "contents": [...],
  "tools": [{
    "function_declarations": [{
      "name": "get_contact_info",
      "description": "Busca informações de um contato",
      "parameters": {
        "type": "object",
        "properties": {
          "contact_id": {
            "type": "string",
            "description": "ID do contato"
          }
        },
        "required": ["contact_id"]
      }
    }]
  }]
}
```

**Response quando IA decide chamar função:**
```json
{
  "candidates": [{
    "content": {
      "parts": [{
        "functionCall": {
          "name": "get_contact_info",
          "args": {
            "contact_id": "123"
          }
        }
      }]
    },
    "finishReason": "STOP"
  }]
}
```

---

## Tools Disponíveis no CRM eCoup

### 1. CRM Tools

#### `get_contact_info`
Busca informações de um contato
```typescript
{
  name: "get_contact_info",
  description: "Busca informações detalhadas de um contato pelo ID ou telefone",
  parameters: {
    contact_id?: string,
    phone?: string
  }
}
```

#### `update_contact`
Atualiza informações de um contato
```typescript
{
  name: "update_contact",
  description: "Atualiza informações de um contato",
  parameters: {
    contact_id: string,
    name?: string,
    email?: string,
    tags?: string[]
  }
}
```

#### `get_deal_info`
Busca informações de um deal
```typescript
{
  name: "get_deal_info",
  description: "Busca informações de um deal/negócio",
  parameters: {
    deal_id: string
  }
}
```

#### `update_deal_stage`
Move deal para outro estágio
```typescript
{
  name: "update_deal_stage",
  description: "Move um deal para outro estágio do pipeline",
  parameters: {
    deal_id: string,
    stage_id: string
  }
}
```

#### `create_deal`
Cria um novo deal
```typescript
{
  name: "create_deal",
  description: "Cria um novo deal/negócio",
  parameters: {
    contact_id: string,
    pipeline_id: string,
    stage_id: string,
    title: string,
    value?: number
  }
}
```

---

### 2. Communication Tools

#### `send_message`
Envia mensagem para um contato
```typescript
{
  name: "send_message",
  description: "Envia uma mensagem para um contato",
  parameters: {
    contact_id: string,
    message: string,
    channel?: 'whatsapp' | 'instagram' | 'email'
  }
}
```

#### `schedule_message`
Agenda uma mensagem futura
```typescript
{
  name: "schedule_message",
  description: "Agenda uma mensagem para ser enviada no futuro",
  parameters: {
    contact_id: string,
    message: string,
    schedule_time: string, // ISO 8601
    channel?: string
  }
}
```

---

### 3. Task & Activity Tools

#### `create_task`
Cria uma tarefa
```typescript
{
  name: "create_task",
  description: "Cria uma nova tarefa",
  parameters: {
    title: string,
    description?: string,
    due_date?: string,
    assigned_to?: string,
    contact_id?: string,
    deal_id?: string
  }
}
```

#### `list_tasks`
Lista tarefas pendentes
```typescript
{
  name: "list_tasks",
  description: "Lista tarefas pendentes",
  parameters: {
    status?: 'pending' | 'completed',
    assigned_to?: string,
    contact_id?: string
  }
}
```

---

### 4. Automation Tools

#### `trigger_automation`
Dispara uma automação específica
```typescript
{
  name: "trigger_automation",
  description: "Dispara uma automação/fluxo específico",
  parameters: {
    automation_id: string,
    contact_id: string,
    data?: object
  }
}
```

#### `add_tag`
Adiciona tag a um contato
```typescript
{
  name: "add_tag",
  description: "Adiciona uma tag a um contato",
  parameters: {
    contact_id: string,
    tag: string
  }
}
```

#### `remove_tag`
Remove tag de um contato
```typescript
{
  name: "remove_tag",
  description: "Remove uma tag de um contato",
  parameters: {
    contact_id: string,
    tag: string
  }
}
```

---

### 5. Knowledge Base Tools

#### `search_knowledge_base`
Busca na base de conhecimento (já implementado)
```typescript
{
  name: "search_knowledge_base",
  description: "Busca informações na base de conhecimento",
  parameters: {
    query: string,
    limit?: number
  }
}
```

---

### 6. Calendar & Scheduling

#### `check_availability`
Verifica disponibilidade de horários
```typescript
{
  name: "check_availability",
  description: "Verifica horários disponíveis para agendamento",
  parameters: {
    date: string,
    duration_minutes?: number
  }
}
```

#### `schedule_meeting`
Agenda uma reunião
```typescript
{
  name: "schedule_meeting",
  description: "Agenda uma reunião com um contato",
  parameters: {
    contact_id: string,
    date_time: string,
    duration_minutes: number,
    title: string,
    description?: string
  }
}
```

---

## Fluxo de Execução

### 1. Primeira Chamada (com tools)
```
User → AI Edge Function → LLM Provider (com tools definidos)
                        ← Response (tool_calls ou text)
```

### 2. Se LLM decidir usar tool
```
AI Edge Function → Tool Executor → Execute ação no banco
                                 → Retorna resultado
```

### 3. Segunda Chamada (com resultado)
```
AI Edge Function → LLM Provider (messages + tool results)
                 ← Final response (texto para usuário)
```

### 4. Return Final Response
```
AI Edge Function → Frontend → User
```

---

## Implementação

### Estrutura de Arquivos

```
supabase/functions/
├── ai-chat-completion/          # Já existe - será atualizado
│   └── index.ts
├── ai-tools-executor/           # NOVO - executa tools
│   └── index.ts
└── ai-tools/                    # NOVO - definições de tools
    ├── crm-tools.ts
    ├── communication-tools.ts
    ├── task-tools.ts
    ├── automation-tools.ts
    └── knowledge-tools.ts
```

### Database

#### Nova Tabela: `ai_tool_executions_crmecoup`
```sql
CREATE TABLE ai_tool_executions_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  input_params JSONB NOT NULL,
  output_result JSONB,
  execution_status TEXT CHECK (execution_status IN ('success', 'error', 'pending')),
  error_message TEXT,
  execution_time_ms INTEGER,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID REFERENCES auth.users(id)
);

CREATE INDEX idx_tool_executions_org ON ai_tool_executions_crmecoup(org_id);
CREATE INDEX idx_tool_executions_status ON ai_tool_executions_crmecoup(execution_status);
CREATE INDEX idx_tool_executions_created ON ai_tool_executions_crmecoup(created_at);
```

### AI Node Type: `ai_agent_with_tools`

Novo tipo de nó que permite configurar quais tools a IA pode usar:

```typescript
{
  id: 'ai_agent_with_tools',
  type: 'action',
  subtype: 'ai_agent',
  label: 'AI Agent com Tools',
  description: 'Agente AI que pode executar ações no CRM',
  config: {
    provider: 'openai',
    model: 'gpt-4o-mini',
    system_message: 'Você é um assistente de CRM...',
    enabled_tools: [
      'get_contact_info',
      'update_contact',
      'create_task',
      'send_message'
    ],
    max_tool_calls: 5, // Evitar loops infinitos
    auto_execute_tools: true, // Executar automaticamente ou pedir confirmação
  }
}
```

---

## User Stories

### Story 1: Cliente pede informações do seu pedido
**Input:** "Qual o status do meu pedido?"
1. IA recebe mensagem + tools disponíveis
2. IA decide chamar `get_deal_info` com contact_id
3. System executa tool e retorna dados do deal
4. IA recebe resultado e responde: "Seu pedido #123 está em andamento, previsão de entrega em 3 dias"

### Story 2: Cliente quer agendar reunião
**Input:** "Quero agendar uma reunião para quarta-feira"
1. IA decide chamar `check_availability` para quarta-feira
2. System retorna horários disponíveis
3. IA responde: "Tenho disponibilidade às 10h, 14h e 16h. Qual prefere?"
4. Cliente escolhe
5. IA chama `schedule_meeting` com horário escolhido
6. IA confirma: "Reunião agendada para quarta às 10h!"

### Story 3: Cliente pede para atualizar dados
**Input:** "Meu novo email é joao@example.com"
1. IA decide chamar `update_contact` com novo email
2. System atualiza contato
3. IA confirma: "Email atualizado com sucesso!"

---

## Próximos Passos

1. ✅ Criar migration para `ai_tool_executions_crmecoup`
2. ✅ Atualizar `ai-chat-completion` para suportar tools
3. ✅ Criar `ai-tools-executor` Edge Function
4. ✅ Implementar cada tool (CRM, Communication, Tasks, etc.)
5. ✅ Criar nó `ai_agent_with_tools` no automation builder
6. ✅ Criar UI para selecionar tools disponíveis
7. ✅ Testar fluxo completo
8. ✅ Documentar para usuários

---

## Configuração no Frontend

### AIConfigForm - Nova seção "Tools"

```typescript
<div className="space-y-4">
  <Label>Tools Disponíveis</Label>
  <div className="grid grid-cols-2 gap-2">
    {availableTools.map(tool => (
      <div key={tool.name} className="flex items-center space-x-2">
        <Checkbox
          id={tool.name}
          checked={enabledTools.includes(tool.name)}
          onCheckedChange={(checked) => {
            if (checked) {
              setEnabledTools([...enabledTools, tool.name]);
            } else {
              setEnabledTools(enabledTools.filter(t => t !== tool.name));
            }
          }}
        />
        <label htmlFor={tool.name} className="text-sm">
          {tool.label}
        </label>
      </div>
    ))}
  </div>
</div>
```

---

## Segurança

### Permissões por Tool
- Cada tool verifica se a org_id tem permissão
- RLS policies aplicadas em todas as queries
- Rate limiting por org (max 100 tool calls/min)
- Logs de todas as execuções

### Validação de Inputs
- Schema validation com Zod
- Sanitização de inputs
- Verificação de IDs (contact_id, deal_id existem?)

---

## Pricing Considerations

Function calling **não tem custo adicional**, mas:
- Usa mais tokens (definições de tools no prompt)
- Pode fazer múltiplas chamadas (user → tool → final response)
- Estimativa: +20-30% de tokens por conversa com tools

Exemplo:
- Sem tools: 500 tokens
- Com 5 tools: 650 tokens (+30%)
- Com tool execution: 950 tokens (+90%)

---

**Status:** 🚧 Design completo - pronto para implementação
