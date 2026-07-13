# Investigação Completa: Problema Multi-Tenant

## 🔍 Descobertas Importantes

### 1. **RLS Policies EXISTEM e estão ativas** ✅

Encontrei as políticas RLS para todas as tabelas principais:

```sql
-- Exemplo: deals_crmecoup
CREATE POLICY "Users can access org deals" ON public.deals_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
```

### 2. **Função Helper `user_has_org_access_crmecoup`** ✅

```sql
CREATE OR REPLACE FUNCTION public.user_has_org_access_crmecoup(user_id UUID, org_id UUID)
RETURNS BOOLEAN
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships_crmecoup
    WHERE memberships_crmecoup.user_id = user_has_org_access_crmecoup.user_id
    AND memberships_crmecoup.org_id = user_has_org_access_crmecoup.org_id
  );
$$;
```

**O que ela faz:** Verifica se o usuário tem um `membership` naquela organização específica.

### 3. **O PROBLEMA REAL** 🚨

A função RLS retorna TRUE para **TODAS as organizações** que o usuário pertence!

**Exemplo:**
- Usuário pertence a Org A e Org B
- Ao fazer query: `SELECT * FROM deals_crmecoup`
- RLS retorna deals da Org A **E** Org B
- Frontend mostra TODOS os deals, sem filtro

**Por quê?**
Porque a política RLS é:
```sql
USING (public.user_has_org_access_crmecoup(auth.uid(), org_id))
```

Isso significa: "Retorne deals de QUALQUER org_id onde `user_has_org_access` retorna TRUE"

Se o usuário tem acesso a 5 organizações, retorna deals de todas as 5!

---

## 🎯 Raiz do Problema

### **RLS não sabe qual organização está "ativa" no momento**

O RLS só sabe:
- ✅ Qual é o usuário (`auth.uid()`)
- ✅ Quais organizações o usuário pertence (via `memberships`)
- ❌ Qual organização o usuário QUER ver agora (não tem como saber)

---

## 💡 Soluções Possíveis

### **Solução 1: Session Variable (Backend)** ⭐ RECOMENDADA

**Como funciona:**
1. Ao trocar de organização, setar uma variável de sessão no Supabase
2. RLS usa essa variável para filtrar

**Implementação:**

```typescript
// Frontend: Ao trocar organização
const switchOrganization = async (orgId: string) => {
  // Setar session variable
  await supabase.rpc('set_current_org_id', { org_id: orgId });

  setCurrentOrganization(org);
  localStorage.setItem('currentOrganizationId', orgId);

  // Não precisa mais de reload!
  // Os hooks vão re-executar e RLS vai filtrar automaticamente
};
```

```sql
-- Backend: Função para setar session variable
CREATE OR REPLACE FUNCTION set_current_org_id(org_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  -- Verificar se usuário tem acesso a essa org
  IF NOT user_has_org_access_crmecoup(auth.uid(), org_id) THEN
    RAISE EXCEPTION 'User does not have access to organization';
  END IF;

  -- Setar na sessão
  PERFORM set_config('app.current_org_id', org_id::text, false);
END;
$$;

-- Modificar RLS para usar session variable
CREATE POLICY "Users can access current org deals" ON public.deals_crmecoup
FOR ALL USING (
  org_id = current_setting('app.current_org_id', true)::uuid
);
```

**Vantagens:**
- ✅ Segurança no backend (RLS continua funcionando)
- ✅ Frontend simples (não precisa filtrar manualmente)
- ✅ Performance (só busca dados da org atual)
- ✅ Sem reload da página

**Desvantagens:**
- ⚠️ Precisa modificar todas as políticas RLS
- ⚠️ Session variable precisa ser setada ao fazer login
- ⚠️ Se session variable não estiver setada, queries falham

---

### **Solução 2: Filtro Manual em Hooks (Frontend)**

**Como funciona:**
Adicionar `.eq('org_id', currentOrganization.id)` em todos os hooks.

**Implementação:**
```typescript
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export function useDeals() {
  const { currentOrganization } = useOrganizationContext();

  const fetchDeals = async () => {
    if (!currentOrganization) return;

    const { data } = await supabase
      .from('deals_crmecoup')
      .select('*')
      .eq('org_id', currentOrganization.id) // ✅ Filtro manual
      .order('created_at', { ascending: false });
  };

  useEffect(() => {
    if (user && currentOrganization) {
      fetchDeals();
    }
  }, [user, currentOrganization]); // ✅ Re-executa ao trocar org
}
```

**Vantagens:**
- ✅ Não precisa modificar backend
- ✅ Debugging fácil (query explícita)
- ✅ RLS continua como segunda camada de segurança

**Desvantagens:**
- ❌ Precisa modificar TODOS os hooks (17 arquivos)
- ❌ Precisa modificar queries diretas em componentes
- ❌ Fácil esquecer de filtrar em novos hooks
- ❌ Duplicação de lógica (RLS + filtro manual)

---

### **Solução 3: Hybrid (Session Variable + Filtro Manual)** ⭐⭐ MAIS SEGURA

Combinar as duas abordagens:
1. Backend: Session variable + RLS modificado
2. Frontend: Filtros manuais nos hooks

**Vantagens:**
- ✅ Segurança em camadas
- ✅ Se esquecer filtro no frontend, RLS bloqueia
- ✅ Performance otimizada

**Desvantagens:**
- ❌ Mais trabalho inicial
- ❌ Precisa manter sincronizado

---

## 📊 Análise de Hooks Atual

### Hooks que JÁ filtram por org_id:
- ✅ `useCampaigns` - 3 filtros por org_id
- ✅ `useChannels` - 3 filtros por org_id
- ✅ `useDashboardMetrics` - 7 filtros por org_id

### Hooks que NÃO filtram:
- ❌ `useDeals` - 0 filtros
- ❌ `useContacts` - 0 filtros
- ❌ `useConversations` - 0 filtros
- ❌ `usePipelines` - 0 filtros
- ❌ `useStages` - 0 filtros
- ❌ `useMembers` - 0 filtros
- ❌ `usePipelineRules` - 0 filtros
- ❌ `useMessages` - 0 filtros

**INCONSISTÊNCIA:** Alguns hooks filtram, outros não!

---

## 🔬 Teste Real Necessário

Para confirmar 100% qual é o comportamento atual, precisamos:

1. **Criar 2 organizações** com dados diferentes
2. **Adicionar o mesmo usuário** nas 2 organizações
3. **Fazer query** de deals sem filtro
4. **Ver** se RLS retorna deals das 2 orgs ou só de uma

### SQL de Teste:

```sql
-- Ver memberships do usuário atual
SELECT
  m.org_id,
  o.name as org_name,
  m.role
FROM memberships_crmecoup m
JOIN organizations_crmecoup o ON m.org_id = o.id
WHERE m.user_id = auth.uid();

-- Ver deals de todas as orgs que o usuário tem acesso
SELECT
  d.id,
  d.title,
  d.org_id,
  o.name as org_name
FROM deals_crmecoup d
JOIN organizations_crmecoup o ON d.org_id = o.id
ORDER BY d.created_at DESC;

-- Testar se RLS filtra corretamente
-- (Se retornar deals de múltiplas orgs, confirmamos o problema)
```

---

## 🎯 Recomendação Final

### **Usar Solução 1 (Session Variable)**

**Por quê?**
1. ✅ Menos código para modificar
2. ✅ Segurança centralizada no backend
3. ✅ Melhor UX (sem reload)
4. ✅ Consistente (RLS filtra tudo automaticamente)
5. ✅ Performance otimizada

### **Plano de Implementação:**

#### **Fase 1: Backend (Session Variable)**
1. Criar função `set_current_org_id()`
2. Criar função `get_current_org_id()`
3. Modificar todas as políticas RLS para usar `current_setting('app.current_org_id')`
4. Testar no SQL Editor

#### **Fase 2: Frontend (OrganizationContext)**
1. Ao trocar organização, chamar `set_current_org_id()`
2. Ao fazer login, setar org_id da primeira organização
3. Remover `window.location.reload()`

#### **Fase 3: Testes**
1. Testar troca de organização
2. Verificar que dados mudam automaticamente
3. Testar criação de novos registros (devem ir para org correta)

#### **Fase 4: Cleanup (Opcional)**
1. Adicionar filtros manuais nos hooks como segunda camada
2. Atualizar hooks inconsistentes

---

## ⚠️ Riscos Identificados

| Risco | Probabilidade | Impacto | Mitigação |
|-------|--------------|---------|-----------|
| Session variable não persistir entre requests | Baixa | Alto | Setar no início de cada request |
| RLS policies modificadas quebrarem funcionalidade | Média | Alto | Testar cada tabela após modificação |
| Usuário sem org ativa não conseguir acessar dados | Alta | Médio | Validar que org_id sempre está setado |
| Session variable ser hackeada | Baixa | Alto | Validar acesso na função set_current_org_id |

---

## 📋 Próximos Passos

### **ANTES de implementar:**
1. ✅ Fazer teste SQL para confirmar comportamento atual
2. ✅ Documentar quais tabelas têm RLS
3. ✅ Listar TODAS as políticas RLS existentes
4. ✅ Verificar se há queries diretas em componentes (não só em hooks)

### **Depois de confirmar:**
1. Implementar Fase 1 (Backend)
2. Testar no SQL Editor
3. Implementar Fase 2 (Frontend)
4. Testar end-to-end
5. Deploy gradual (feature flag?)

---

## 🚦 Decisão Requerida

**Pergunta para o desenvolvedor:**

Você prefere:

**A) Solução 1 (Session Variable)** - Mais elegante, menos código, mas requer modificar RLS

**B) Solução 2 (Filtro Manual)** - Mais trabalhosa, mas não mexe em RLS

**C) Solução 3 (Hybrid)** - Mais segura, mas mais complexa

**D) Fazer teste SQL primeiro** - Para confirmar 100% o problema antes de decidir

**Minha recomendação: D, depois A**
