# AI Test Panel & Model Selector - Implementation Guide

## ✅ O Que Foi Criado

### 1. **AI Models Configuration** (`src/lib/ai-models.ts`)
- Lista completa de modelos por provider (OpenAI, Claude, Gemini)
- 16 modelos no total:
  - **OpenAI**: 4 modelos (gpt-4o, gpt-4o-mini, gpt-4-turbo, gpt-3.5-turbo)
  - **Claude**: 4 modelos (3.5 Sonnet, 3.5 Haiku, 3 Opus, 3 Sonnet)
  - **Gemini**: 4 modelos (2.0 Flash Exp, 1.5 Flash, 1.5 Pro, 1.0 Pro)
- Informações de cada modelo:
  - Nome e descrição
  - Context window
  - Custo por 1K tokens (input/output)
- Helper functions:
  - `getModelsByProvider()` - Retorna modelos por provider
  - `getDefaultModel()` - Retorna modelo recomendado
  - `getModelInfo()` - Busca info de um modelo específico
  - `formatCost()` - Formata custo para exibição

### 2. **AI Model Selector Component** (`src/components/automations/config/AIModelSelector.tsx`)
- Dropdown dinâmico que muda baseado no provider selecionado
- Exibe para cada modelo:
  - Nome e descrição
  - Badge "Grátis" para modelos gratuitos
  - Custo de input/output
- Integra com React Hook Form
- Estilo consistente com shadcn/ui

### 3. **AI Test Panel Component** (`src/components/automations/config/AITestPanel.tsx`)
- Painel de teste dentro do config panel
- Funcionalidades:
  - Textarea para mensagem de teste
  - Botão "Testar IA" com loading state
  - Exibe resposta da IA
  - Mostra métricas: tokens usados, custo USD, latência
  - Error handling com alerts
- Chama `ai-chat-completion` Edge Function
- Usa configurações atuais do formulário (provider, model, system_message, etc.)

---

## 🚧 O Que Falta Fazer

### Integrar no AIConfigForm.tsx

Precisa adicionar no arquivo `src/components/automations/config/AIConfigForm.tsx`:

#### 1. Adicionar Imports

```typescript
import { AIModelSelector } from './AIModelSelector';
import { AITestPanel } from './AITestPanel';
import { toast } from 'sonner';
```

#### 2. Substituir Campo de Model no AIChatForm

**Localizar (linhas 190-205):**
```typescript
<FormField
  control={form.control}
  name="model"
  render={({ field }) => (
    <FormItem>
      <FormLabel>Model</FormLabel>
      <FormControl>
        <Input placeholder="gpt-4o-mini (deixe vazio para usar padrão)" {...field} />
      </FormControl>
      <FormDescription>
        Modelo específico (opcional)
      </FormDescription>
      <FormMessage />
    </FormItem>
  )}
/>
```

**Substituir por:**
```typescript
<FormField
  control={form.control}
  name="model"
  render={({ field }) => (
    <AIModelSelector
      provider={form.watch('provider') || 'openai'}
      value={field.value}
      onChange={field.onChange}
      description="Modelo de IA a ser usado (cada modelo tem custo e capacidades diferentes)"
    />
  )}
/>
```

#### 3. Adicionar AI Test Panel no Final do AIChatForm

**Adicionar depois do último FormField (após linha 309):**
```typescript
{/* Painel de Teste */}
{form.watch('provider') && form.watch('system_message') && (
  <AITestPanel
    provider={form.watch('provider')}
    model={form.watch('model')}
    systemMessage={form.watch('system_message')}
    temperature={form.watch('temperature') || 0.7}
    maxTokens={form.watch('max_tokens') || 1000}
  />
)}
```

#### 4. (Opcional) Adicionar no AIIntentForm também

Repetir o mesmo processo para `AIIntentForm` se quiser que ele também tenha model selector e teste.

---

## 📸 Como Ficará

### Antes (Input Manual):
```
Model: [____________________]
       gpt-4o-mini (deixe vazio para usar padrão)
```

### Depois (Dropdown Dinâmico):
```
Modelo: [▼ GPT-4o Mini                    Grátis]
        ├─ GPT-4o Mini - Rápido e econômico
        ├─ GPT-4o - Modelo mais capaz
        ├─ GPT-4 Turbo - Otimizado para velocidade
        └─ GPT-3.5 Turbo - Econômico
```

### Painel de Teste:
```
┌─ Testar Configuração ─────────────────┐
│                                        │
│ [Textarea: Digite uma mensagem...]    │
│                                        │
│ [Testar IA]                           │
│                                        │
│ ✓ Resposta da IA:                     │
│ ┌────────────────────────────────┐   │
│ │ Olá! Como posso ajudar você?   │   │
│ └────────────────────────────────┘   │
│                                        │
│ [150 tokens] [$0.000090] [1250ms]    │
└────────────────────────────────────────┘
```

---

## 🎯 Benefícios

### Model Selector:
✅ **UX Melhorada** - Usuário vê todos modelos disponíveis
✅ **Transparência de Custos** - Mostra custo de cada modelo
✅ **Recomendações** - Primeiro item é sempre o recomendado
✅ **Informação Rica** - Descrição de cada modelo
✅ **Visual Claro** - Badge verde para modelos gratuitos

### Test Panel:
✅ **Validação Imediata** - Testa antes de salvar
✅ **Debug Fácil** - Vê exatamente o que a IA responde
✅ **Métricas Visíveis** - Tokens, custo, latência
✅ **Error Handling** - Mostra erros de forma clara
✅ **Contexto Real** - Usa configurações atuais do form

---

## 🔧 Código Completo para Integração

### Arquivo: `src/components/automations/config/AIConfigForm.tsx`

**Adicionar nos imports (linha 27-28):**
```typescript
import { AIModelSelector } from './AIModelSelector';
import { AITestPanel } from './AITestPanel';
```

**Substituir o FormField de model (linhas 190-205):**
```typescript
<FormField
  control={form.control}
  name="model"
  render={({ field }) => (
    <AIModelSelector
      provider={form.watch('provider') || 'openai'}
      value={field.value}
      onChange={field.onChange}
      description="Modelo de IA a ser usado"
    />
  )}
/>
```

**Adicionar no final do AIChatForm (depois da linha 309, antes do `</div>`):**
```typescript
{/* Painel de Teste */}
{form.watch('provider') && form.watch('system_message') && (
  <AITestPanel
    provider={form.watch('provider')}
    model={form.watch('model')}
    systemMessage={form.watch('system_message')}
    temperature={form.watch('temperature') || 0.7}
    maxTokens={form.watch('max_tokens') || 1000}
  />
)}
```

---

## 📋 Checklist de Implementação

- [x] Criar `src/lib/ai-models.ts` com lista de modelos
- [x] Criar `src/components/automations/config/AIModelSelector.tsx`
- [x] Criar `src/components/automations/config/AITestPanel.tsx`
- [ ] Adicionar imports no `AIConfigForm.tsx`
- [ ] Substituir Input de model por AIModelSelector
- [ ] Adicionar AITestPanel no final do AIChatForm
- [ ] Testar dropdown de modelos (muda ao trocar provider)
- [ ] Testar painel de teste com mensagem real
- [ ] Verificar se métricas aparecem corretamente

---

## 🐛 Troubleshooting

### Erro: "Cannot find module '@/lib/ai-models'"
**Solução:** Certifique-se que o arquivo `src/lib/ai-models.ts` foi criado

### Erro: "form.watch is not a function"
**Solução:** Certifique-se que está usando `useForm` do react-hook-form

### Dropdown não muda quando troca provider
**Solução:** Verifique se está usando `form.watch('provider')` no prop provider

### Test Panel não aparece
**Solução:** Verifique se há provider e system_message preenchidos

---

## 🚀 Próximos Passos

Depois de integrar no AIConfigForm:

1. **Testar end-to-end:**
   - Criar nova automação
   - Adicionar nó "AI Response"
   - Selecionar provider
   - Ver dropdown de modelos mudar
   - Escrever mensagem de teste
   - Clicar em "Testar IA"
   - Verificar resposta

2. **Aplicar em outros nós AI:**
   - AIIntentForm também pode ter model selector
   - AIQuestionForm também pode ter teste

3. **Melhorias futuras:**
   - Cache de testes (evitar chamadas repetidas)
   - Histórico de testes
   - Comparar respostas de diferentes modelos
   - Export de testes para documentação

---

**Status:** Componentes criados, aguardando integração no AIConfigForm.tsx

**Quer que eu faça a integração agora?** 🚀
