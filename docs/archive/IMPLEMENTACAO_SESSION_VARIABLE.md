# Implementação: Session Variable para Multi-Tenancy

## ✅ Implementação Completa

Esta solução usa **Session Variables do PostgreSQL** para rastrear qual organização está ativa no momento, permitindo que o RLS filtre automaticamente os dados.

---

## 📋 Arquivos Criados/Modificados

### 1. **Migrações do Banco de Dados**

#### `supabase/migrations/20251010000008_session_org_variable.sql`
**O que faz:**
- Cria função `set_current_org_id(org_id)` - Define a organização ativa
- Cria função `get_current_org_id()` - Retorna a organização ativa
- Cria função `current_org_matches(org_id)` - Helper para RLS
- Cria função `auto_set_first_org()` - Define primeira org no login

**Funções principais:**
```sql
-- Setar organização ativa
SELECT set_current_org_id('uuid-da-org');

-- Obter organização ativa
SELECT get_current_org_id();

-- Verificar se org bate com a ativa (usado no RLS)
SELECT current_org_matches('uuid-da-org');
```

#### `supabase/migrations/20251010000009_update_rls_policies.sql`
**O que faz:**
- Substitui TODAS as políticas RLS existentes
- Nova lógica: `current_org_matches(org_id) AND user_has_org_access_crmecoup(auth.uid(), org_id)`
- Garante segurança em duas camadas:
  1. Org ativa (session variable)
  2. Usuário tem acesso (membership)

**Tabelas atualizadas:**
- ✅ `deals_crmecoup`
- ✅ `contacts_crmecoup`
- ✅ `conversations_crmecoup`
- ✅ `messages_crmecoup`
- ✅ `campaigns_crmecoup`
- ✅ `campaign_messages_crmecoup`
- ✅ `channels_crmecoup`
- ✅ `pipelines_crmecoup`
- ✅ `stages_crmecoup`
- ✅ `memberships_crmecoup` (especial - permite ver todos os memberships do usuário)
- ✅ `pipeline_rules_crmecoup`
- ✅ `user_roles_crmecoup`

### 2. **Frontend - OrganizationContext**

#### `src/contexts/OrganizationContext.tsx`
**Mudanças:**
1. Importa `useToast` para feedback ao usuário
2. Função `setSessionOrgId()` - Chama `set_current_org_id` no Supabase
3. Função `switchOrganization()` agora é `async` e:
   - Chama `set_current_org_id` no backend
   - Mostra toast de sucesso/erro
   - Atualiza estado local
   - **Ainda usa `window.location.reload()`** (pode ser removido posteriormente)

**Comportamento:**
- Ao fazer login: Seta automaticamente a primeira organização
- Ao trocar de org: Chama RPC do Supabase e recarrega página
- Session variable persiste durante toda a sessão

---

## 🔧 Como Funciona

### **Fluxo Completo:**

```
1. USUÁRIO FAZ LOGIN
   ↓
2. OrganizationContext.fetchOrganizations()
   ↓
3. Busca organizações do usuário via RLS
   ↓
4. Seleciona primeira org (ou última salva)
   ↓
5. Chama set_current_org_id(org_id)
   ↓
6. Session variable setada: app.current_org_id = 'uuid'
   ↓
7. Usuário navega pela aplicação
   ↓
8. TODAS as queries passam pelo RLS
   ↓
9. RLS verifica: current_org_matches(org_id)?
   ↓
10. Retorna APENAS dados da org ativa
```

### **Ao Trocar de Organização:**

```
1. Usuário clica em outra org no seletor
   ↓
2. switchOrganization(newOrgId)
   ↓
3. Chama set_current_org_id(newOrgId)
   ↓
4. Valida se usuário tem acesso (RPC)
   ↓
5. Session variable atualizada
   ↓
6. Toast de sucesso
   ↓
7. window.location.reload()
   ↓
8. Página recarrega com dados da nova org
```

---

## 🚀 Como Executar a Migração

### **1. Execute as migrações:**

```bash
supabase db push
```

### **2. Verifique se as funções foram criadas:**

Execute no Supabase SQL Editor:

```sql
-- Ver funções criadas
SELECT
  proname as function_name,
  pg_get_function_arguments(oid) as arguments,
  prosecdef as is_security_definer
FROM pg_proc
WHERE proname LIKE '%current_org%'
  OR proname IN ('set_current_org_id', 'get_current_org_id', 'auto_set_first_org')
ORDER BY proname;
```

**Resultado esperado:**
- `set_current_org_id(org_id_param uuid)`
- `get_current_org_id()`
- `current_org_matches(org_id_param uuid)`
- `auto_set_first_org()`

### **3. Verifique se as políticas RLS foram atualizadas:**

```sql
SELECT
  tablename,
  policyname,
  cmd,
  qual as using_expression
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename LIKE '%_crmecoup'
  AND policyname LIKE '%current org%'
ORDER BY tablename, policyname;
```

**Resultado esperado:**
Todas as tabelas principais devem ter políticas com "current org" no nome.

---

## 🧪 Como Testar

### **Teste 1: Verificar Session Variable**

```sql
-- 1. Setar organização manualmente
SELECT set_current_org_id('UUID-DA-SUA-ORG');

-- 2. Verificar se foi setada
SELECT get_current_org_id();

-- 3. Buscar deals - deve retornar só da org ativa
SELECT id, title, org_id FROM deals_crmecoup LIMIT 10;
```

### **Teste 2: Trocar de Organização**

1. Faça login no sistema
2. Verifique qual organização está ativa (canto superior esquerdo)
3. Observe os dados na tela (deals, contatos, conversas)
4. Clique no seletor de organização
5. Escolha outra organização
6. Deve aparecer toast "Organização alterada"
7. Página recarrega
8. **Verifique se os dados mudaram!**

### **Teste 3: Criar Novo Registro**

1. Selecione Organização A
2. Crie um novo deal
3. Verifique que o deal aparece
4. Troque para Organização B
5. **O deal NÃO deve aparecer** (está em outra org)
6. Volte para Organização A
7. Deal deve aparecer novamente

---

## ⚠️ Problemas Conhecidos e Soluções

### **Problema 1: "Session variable não está setada"**

**Sintoma:** Ao fazer query, nenhum dado é retornado.

**Causa:** Session variable `app.current_org_id` não foi setada.

**Solução:**
```sql
-- Verificar se está setada
SELECT current_setting('app.current_org_id', true);

-- Se retornar NULL, setar manualmente
SELECT set_current_org_id('UUID-DA-ORG');
```

### **Problema 2: "User does not have access to organization"**

**Sintoma:** Erro ao chamar `set_current_org_id`.

**Causa:** Usuário não tem membership na organização que está tentando setar.

**Solução:**
```sql
-- Verificar memberships do usuário
SELECT org_id, role
FROM memberships_crmecoup
WHERE user_id = auth.uid();

-- Setar apenas org_id que aparece na lista
```

### **Problema 3: Dados ainda aparecem de todas as orgs**

**Sintoma:** Mesmo após trocar de org, vejo dados de múltiplas organizações.

**Causas possíveis:**
1. Migração RLS não foi executada
2. Session variable não está setada
3. Cache do navegador

**Soluções:**
```sql
-- 1. Verificar políticas RLS
SELECT * FROM pg_policies WHERE tablename = 'deals_crmecoup';

-- 2. Verificar session variable
SELECT current_setting('app.current_org_id', true);

-- 3. Limpar cache do navegador
-- Ctrl+Shift+Delete → Limpar tudo
```

---

## 🔒 Segurança

### **Camadas de Segurança:**

1. **Função `set_current_org_id` valida acesso:**
   ```sql
   IF NOT user_has_org_access_crmecoup(auth.uid(), org_id_param) THEN
     RAISE EXCEPTION 'User does not have access to organization';
   END IF;
   ```

2. **RLS verifica duas condições:**
   ```sql
   current_org_matches(org_id) -- Org ativa
   AND
   user_has_org_access_crmecoup(auth.uid(), org_id) -- Tem membership
   ```

3. **Session Variable é por conexão:**
   - Não pode ser manipulada pelo frontend
   - Só pode ser setada via RPC com validação
   - Isolada entre usuários diferentes

### **Não é possível:**
- ❌ Usuário A ver dados de organização que não tem acesso
- ❌ Manipular session variable pelo browser DevTools
- ❌ Bypassar validação de membership
- ❌ SQL Injection (funções com SECURITY DEFINER)

---

## 📊 Performance

### **Antes (sem session variable):**
```
SELECT * FROM deals_crmecoup
↓
RLS retorna: Deals de TODAS as orgs do usuário (ex: 1000 deals)
↓
Frontend precisa filtrar: Deals de 1 org apenas (ex: 200 deals)
↓
800 deals foram buscados à toa
```

### **Depois (com session variable):**
```
SELECT * FROM deals_crmecoup
↓
RLS retorna: Deals APENAS da org ativa (ex: 200 deals)
↓
Frontend recebe exatamente o que precisa
↓
5x mais eficiente!
```

---

## 🎯 Próximos Passos (Otimizações Futuras)

### **1. Remover `window.location.reload()`** (Opcional)

Atualmente ainda usamos reload ao trocar de org. Para remover:

1. Modificar hooks para dependerem de `currentOrganization`
2. Adicionar `currentOrganization` nas dependências do `useEffect`
3. Remover linha 182 do `OrganizationContext.tsx`

**Benefício:** UX mais fluida, sem reload da página.

### **2. Adicionar Loading Global** (Recomendado)

Mostrar skeleton/spinner enquanto troca de org:

```typescript
const [switching, setSwitching] = useState(false);

const switchOrganization = async (orgId: string) => {
  setSwitching(true);
  // ... resto do código
  setSwitching(false);
};
```

### **3. Persistir em Cookie** (Avançado)

Para manter org ativa entre sessões sem localStorage:

```typescript
document.cookie = `current_org_id=${orgId}; path=/; max-age=31536000`;
```

---

## 📚 Referências

- [PostgreSQL Session Variables](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET)
- [Supabase RLS Policies](https://supabase.com/docs/guides/auth/row-level-security)
- [Supabase RPC Functions](https://supabase.com/docs/reference/javascript/rpc)

---

## ✅ Checklist de Validação

Antes de considerar a implementação completa, verifique:

- [ ] Migrações executadas sem erros
- [ ] Funções criadas e acessíveis
- [ ] Políticas RLS atualizadas em todas as tabelas
- [ ] OrganizationContext atualizado
- [ ] Teste de troca de organização funciona
- [ ] Dados aparecem apenas da org ativa
- [ ] Criar novo registro vai para org correta
- [ ] Memberships continuam acessíveis (listar orgs)
- [ ] Toast de feedback aparece ao trocar
- [ ] Erro tratado quando org não existe

---

**Status:** ✅ Implementação completa e pronta para teste!
