# AIConfigForm Integration Patch

## Aplicar as seguintes mudanças no arquivo:
`src/components/automations/config/AIConfigForm.tsx`

### 1. Adicionar imports (depois da linha 27)

```typescript
// ADICIONAR estas 2 linhas:
import { AIModelSelector } from './AIModelSelector';
import { AITestPanel } from './AITestPanel';
```

### 2. Substituir o campo "model" no AIChatForm (linhas 190-205)

**PROCURAR por:**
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

**SUBSTITUIR por:**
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

### 3. Adicionar Test Panel no final do AIChatForm (depois da linha 309, antes do `</div>`)

**PROCURAR por:**
```typescript
      </FormItem>
    </div>  // <-- Esta é a linha 310, ADICIONAR ANTES deste </div>
  );
}
```

**ADICIONAR antes do `</div>` de fechamento:**
```typescript
      </FormItem>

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
    </div>
  );
}
```

---

## Comandos para Aplicar (Opção Alternativa)

Se preferir, você pode usar estes comandos sed (mais arriscado):

```bash
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow

# Backup
cp src/components/automations/config/AIConfigForm.tsx src/components/automations/config/AIConfigForm.tsx.bak

# Adicionar imports (ajustar linha conforme necessário)
sed -i '' '28 a\
import { AIModelSelector } from '"'"'./AIModelSelector'"'"';\
import { AITestPanel } from '"'"'./AITestPanel'"'"';
' src/components/automations/config/AIConfigForm.tsx
```

**RECOMENDAÇÃO:** Fazer manualmente no VS Code/Cursor para evitar erros.

---

## Teste Rápido

Depois de aplicar as mudanças:

1. Abrir `/app/automations`
2. Criar nova automação
3. Adicionar nó "AI Response"
4. Verificar se dropdown de modelos aparece
5. Trocar provider (OpenAI → Claude → Gemini)
6. Ver se modelos mudam no dropdown
7. Preencher system message
8. Escrever mensagem de teste
9. Clicar "Testar IA"
10. Verificar se resposta aparece com métricas

---

## Status

- ✅ Componentes criados
- ⏳ Aguardando integração manual no AIConfigForm.tsx
- ⏳ Aguardando testes

**Precisa de ajuda para integrar?**
