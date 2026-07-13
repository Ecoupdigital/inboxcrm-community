# Plano de Correção: Multi-tenancy (Filtro por Organização)

## 🔍 Problema Identificado

Ao trocar de organização no seletor, os dados **não são filtrados por `org_id`**, mostrando sempre os mesmos dados independente da organização selecionada.

---

## 🎯 Causas Raiz Encontradas

### 1. **Hooks NÃO filtram por `org_id`** ❌
Todos os principais hooks de dados buscam TODOS os registros sem filtro de organização:

- ✅ `useDeals` - linha 35-43: **NÃO filtra** por `org_id`
- ✅ `useContacts` - linha 32-35: **NÃO filtra** por `org_id`
- ✅ `useConversations` - linha 163: **NÃO filtra** por `org_id`
- ✅ `useCampaigns` - *precisa verificar*
- ✅ `usePipelines` - *precisa verificar*

**Código problemático (exemplo `useDeals`):**
```typescript
const fetchDeals = async () => {
  const { data, error } = await supabase
    .from('deals_crmecoup')
    .select(`...`)
    .order('created_at', { ascending: false });
    // ❌ FALTA: .eq('org_id', currentOrganization.id)
}
```

### 2. **Hooks NÃO dependem de `currentOrganization`** ❌
Os `useEffect` só dependem de `user`, não de `currentOrganization`:

```typescript
useEffect(() => {
  if (user) {
    fetchDeals();
  }
}, [user]); // ❌ Deveria ser [user, currentOrganization]
```

### 3. **Hooks NÃO importam `useOrganizationContext`** ❌
Os hooks não têm acesso ao contexto de organização atual.

### 4. **Reload da página é usado como solução temporária** ⚠️
No `OrganizationContext`, ao trocar de organização, é feito `window.location.reload()` (linha 119), o que é uma solução não ideal.

---

## 📋 Plano de Correção (3 Abordagens Possíveis)

### **Abordagem 1: Modificar todos os hooks** (Mais trabalhosa, mais correta)

**Vantagens:**
- ✅ Dados atualizados em tempo real ao trocar organização
- ✅ Sem reload da página (UX melhor)
- ✅ Performance otimizada (só busca dados da org atual)

**Desvantagens:**
- ❌ Precisa modificar TODOS os hooks manualmente
- ❌ Mais código para escrever
- ❌ Maior chance de erros

**Arquivos a modificar:**
1. `src/hooks/useDeals.ts`
2. `src/hooks/useContacts.ts`
3. `src/hooks/useConversations.ts`
4. `src/hooks/useCampaigns.ts`
5. `src/hooks/usePipelines.ts`
6. `src/hooks/useStages.ts`
7. Outros hooks que buscam dados multi-tenant

**Exemplo de correção:**
```typescript
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export function useDeals() {
  const { currentOrganization } = useOrganizationContext();

  useEffect(() => {
    if (user && currentOrganization) {
      fetchDeals();
    }
  }, [user, currentOrganization]); // ✅ Agora depende da organização

  const fetchDeals = async () => {
    if (!currentOrganization) return;

    const { data, error } = await supabase
      .from('deals_crmecoup')
      .select(`...`)
      .eq('org_id', currentOrganization.id) // ✅ Filtro por org
      .order('created_at', { ascending: false });
  }
}
```

---

### **Abordagem 2: Confiar nas políticas RLS** (Mais simples, depende do backend)

**Vantagens:**
- ✅ Menos código frontend
- ✅ Segurança no backend
- ✅ Manutenção mais fácil

**Desvantagens:**
- ❌ RLS pode ter bugs (já tivemos problema de recursão)
- ❌ Difícil debugar
- ❌ Ainda precisa do reload para atualizar dados

**Como funciona:**
As políticas RLS do Supabase deveriam filtrar automaticamente por `org_id` baseado no `user_id` atual, mas isso requer que as políticas estejam corretas e que o usuário tenha apenas uma organização ativa por vez.

**Problema:** No sistema atual, um usuário pode estar em MÚLTIPLAS organizações, então o RLS não sabe qual organização filtrar.

---

### **Abordagem 3: Hybrid - RLS + Session Variable** (Recomendada)

**Vantagens:**
- ✅ Combina segurança do backend com flexibilidade do frontend
- ✅ RLS pode usar a variável de sessão para filtrar
- ✅ Menos código que Abordagem 1

**Desvantagens:**
- ❌ Requer modificação nas políticas RLS
- ❌ Mais complexo de implementar

**Como funciona:**
1. Ao trocar de organização, salvar `current_org_id` em uma session variable do Supabase
2. Modificar políticas RLS para filtrar por essa variável
3. Hooks continuam simples, o filtro acontece no backend

**Exemplo:**
```typescript
// Ao trocar organização
await supabase.rpc('set_current_org', { org_id: orgId });

// Política RLS
CREATE POLICY "Users see data from current org" ON deals_crmecoup
FOR SELECT USING (
  org_id = current_setting('app.current_org_id')::uuid
);
```

---

## 🏆 Recomendação Final

**Usar Abordagem 1** (Modificar hooks) porque:

1. ✅ **Controle total** - Sabemos exatamente o que está sendo filtrado
2. ✅ **Debugging fácil** - Podemos ver o `org_id` nas queries
3. ✅ **UX melhor** - Sem reload da página
4. ✅ **Compatível** - Funciona com RLS como segunda camada de segurança
5. ✅ **Manutenível** - Código explícito é mais fácil de manter

---

## 📝 Checklist de Implementação

### Fase 1: Hooks Principais (Crítico)
- [ ] Modificar `useDeals.ts`
  - [ ] Importar `useOrganizationContext`
  - [ ] Adicionar filtro `.eq('org_id', currentOrganization.id)`
  - [ ] Atualizar dependências do useEffect
  - [ ] Testar criação/atualização de deals

- [ ] Modificar `useContacts.ts`
  - [ ] Importar `useOrganizationContext`
  - [ ] Adicionar filtro `.eq('org_id', currentOrganization.id)`
  - [ ] Atualizar dependências do useEffect
  - [ ] Testar criação/atualização de contatos

- [ ] Modificar `useConversations.ts`
  - [ ] Importar `useOrganizationContext`
  - [ ] Adicionar filtro `.eq('org_id', currentOrganization.id)`
  - [ ] Atualizar dependências do useEffect
  - [ ] Testar listagem de conversas

- [ ] Modificar `useCampaigns.ts`
  - [ ] Importar `useOrganizationContext`
  - [ ] Adicionar filtro `.eq('org_id', currentOrganization.id)`
  - [ ] Atualizar dependências do useEffect

- [ ] Modificar `usePipelines.ts`
  - [ ] Importar `useOrganizationContext`
  - [ ] Adicionar filtro `.eq('org_id', currentOrganization.id)`
  - [ ] Atualizar dependências do useEffect

### Fase 2: Remover Reload (UX)
- [ ] Atualizar `OrganizationContext.tsx`
  - [ ] Remover `window.location.reload()` da função `switchOrganization`
  - [ ] Adicionar toast de feedback "Organização alterada"

### Fase 3: Loading States
- [ ] Adicionar loading state global ao trocar organização
- [ ] Mostrar skeleton/spinner enquanto carrega dados da nova org

### Fase 4: Testes
- [ ] Testar troca entre 2 organizações com dados diferentes
- [ ] Verificar que deals mostram apenas da org atual
- [ ] Verificar que contacts mostram apenas da org atual
- [ ] Verificar que conversas mostram apenas da org atual
- [ ] Verificar que campanhas mostram apenas da org atual
- [ ] Verificar criação de novo registro (deve ir para org atual)

### Fase 5: Segurança (RLS como backup)
- [ ] Verificar que políticas RLS estão corretas
- [ ] Testar que mesmo manipulando frontend, RLS bloqueia acesso

---

## ⚠️ Riscos e Mitigações

| Risco | Probabilidade | Impacto | Mitigação |
|-------|--------------|---------|-----------|
| Esquecer de filtrar algum hook | Alta | Alto | Criar lista completa de todos os hooks antes |
| Quebrar funcionalidade existente | Média | Alto | Testar cada hook após modificação |
| Performance ruim com muitos dados | Baixa | Médio | Já está filtrando por org, performance deve melhorar |
| RLS conflitar com filtros manuais | Baixa | Baixo | RLS deve ser segunda camada, não primeira |

---

## 🎯 Resultado Esperado

Após implementação:
- ✅ Ao trocar de organização, dados são atualizados automaticamente
- ✅ Cada organização mostra apenas seus próprios dados
- ✅ Sem reload da página
- ✅ UX fluída e rápida
- ✅ Segurança mantida com RLS como backup

---

## 📊 Estimativa de Esforço

- **Fase 1 (Hooks)**: 2-3 horas
- **Fase 2 (UX)**: 30 min
- **Fase 3 (Loading)**: 1 hora
- **Fase 4 (Testes)**: 1-2 horas
- **Fase 5 (Segurança)**: 30 min

**Total: 5-7 horas de trabalho**

---

## 🚀 Ordem de Execução Recomendada

1. Criar branch: `fix/multi-tenant-org-filter`
2. Modificar hooks um por um (começar por `useDeals` como piloto)
3. Testar cada hook antes de passar para o próximo
4. Remover reload apenas após TODOS os hooks estarem prontos
5. Adicionar loading states
6. Testar tudo junto
7. Merge para main
