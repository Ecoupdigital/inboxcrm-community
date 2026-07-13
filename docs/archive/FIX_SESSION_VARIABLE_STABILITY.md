# Fix: Session Variable Stability

## Problema Identificado

A session variable do PostgreSQL (`app.current_org_id`) estava sendo perdida aleatoriamente após recarregar a página, causando instabilidade nos dados exibidos:

- Às vezes os dados apareciam corretamente
- Às vezes os dados desapareciam após refresh
- Comportamento inconsistente e imprevisível

### Causa Raiz

**Race Condition**: Os hooks de dados (useConversations, useCampaigns, etc.) começavam a carregar dados assim que o `user` estava disponível, mas ANTES da session variable estar configurada no Supabase. Isso criava uma condição de corrida onde:

1. OrganizationContext inicia carregamento
2. Hooks detectam `user` e iniciam queries
3. Session variable ainda não está setada
4. RLS retorna dados vazios (nenhuma org_id na sessão)
5. Session variable é setada (tarde demais)

## Solução Implementada

### 1. Bloqueio de Renderização

**Arquivo**: `src/contexts/OrganizationContext.tsx`

O OrganizationProvider agora **bloqueia a renderização** dos componentes filhos até que a session variable esteja configurada:

```tsx
return (
  <OrganizationContext.Provider value={value}>
    {loading ? (
      <div className="flex h-screen w-screen items-center justify-center">
        <div className="text-center">
          <div className="inline-block h-8 w-8 animate-spin...">
            Carregando...
          </div>
          <p>Carregando organização...</p>
        </div>
      </div>
    ) : children}
  </OrganizationContext.Provider>
);
```

**Benefício**: Nenhum hook executa até que `loading = false`, garantindo que a session variable está pronta.

### 2. Ordem de Execução Garantida

**Arquivo**: `src/contexts/OrganizationContext.tsx` (linha 104-120)

A session variable é setada ANTES de atualizar o estado:

```tsx
// 1. Setar session variable PRIMEIRO
if (selectedOrg) {
  const success = await setSessionOrgId(selectedOrg.id);
  if (!success) {
    console.error('❌ Failed to set session org_id');
    toast({ /* aviso ao usuário */ });
  }
}

// 2. Só DEPOIS atualizar o estado
setCurrentOrganization(selectedOrg);
setCurrentMembership(selectedMembership);

// 3. Por fim, liberar loading
setLoading(false); // no finally block
```

**Benefício**: Estado só é atualizado após confirmação de que session variable está configurada.

### 3. Verificação Dupla da Session Variable

**Arquivo**: `src/contexts/OrganizationContext.tsx` (setSessionOrgId function)

Após setar a session variable, verificamos se ela foi realmente configurada:

```tsx
const setSessionOrgId = async (orgId: string) => {
  // 1. Setar
  const { error } = await supabase.rpc('set_current_org_id', {
    org_id_param: orgId
  });
  if (error) return false;

  // 2. Verificar
  const { data: verifyOrgId, error: verifyError } =
    await supabase.rpc('get_current_org_id');

  if (verifyError || verifyOrgId !== orgId) {
    console.error('❌ Verification failed');
    return false;
  }

  console.log('✅ Set and verified:', orgId);
  return true;
};
```

**Benefício**: Detecta falhas silenciosas na configuração da session variable.

### 4. Feedback Visual ao Usuário

Se houver problema ao configurar a session variable, o usuário recebe feedback imediato:

```tsx
toast({
  title: 'Aviso',
  description: 'Houve um problema ao configurar a organização. Recarregue a página se os dados não aparecerem.',
  variant: 'destructive'
});
```

## Como Testar

### Teste 1: Carregamento Inicial

1. Faça logout completo
2. Limpe localStorage: `localStorage.clear()`
3. Faça login novamente
4. **Esperado**:
   - Ver tela de loading "Carregando organização..."
   - Console mostra: `✅ Session org_id set and verified successfully: [uuid]`
   - Dados aparecem corretamente

### Teste 2: Refresh da Página

1. Com dados carregados, pressione F5 (refresh)
2. **Esperado**:
   - Ver tela de loading brevemente
   - Console mostra: `✅ Session org_id set and verified successfully`
   - Mesmos dados aparecem novamente

### Teste 3: Troca de Organização

1. Clique no seletor de organização no sidebar
2. Escolha outra organização
3. **Esperado**:
   - Console mostra: `✅ Session org_id set and verified successfully: [novo-uuid]`
   - Página recarrega
   - Dados da nova organização aparecem

### Teste 4: Múltiplos Refreshes

1. Faça 5-10 refreshes seguidos (F5 repetidamente)
2. **Esperado**:
   - Todas as vezes: loading screen → dados corretos
   - Console sempre mostra verificação bem-sucedida
   - Sem erros de RLS no console

### Teste 5: Verificar Console Logs

Abra DevTools → Console e verifique:

**Logs esperados em cada carregamento:**
```
✅ Session org_id set and verified successfully: [uuid-da-org]
```

**Logs que indicam problema:**
```
❌ Error setting session org_id: ...
❌ Error verifying session org_id: ...
❌ Session org_id verification failed. Expected: ... Got: ...
❌ Failed to set session org_id, data may not load correctly
```

Se você ver qualquer log com ❌, há um problema que precisa ser investigado.

## Fluxo de Carregamento Completo

```mermaid
sequenceDiagram
    participant User
    participant OrganizationContext
    participant Supabase
    participant Hooks
    participant UI

    User->>OrganizationContext: Page Load
    OrganizationContext->>UI: Show Loading Screen
    OrganizationContext->>Supabase: Fetch memberships
    Supabase-->>OrganizationContext: Return organizations
    OrganizationContext->>OrganizationContext: Select org from localStorage
    OrganizationContext->>Supabase: set_current_org_id(orgId)
    Supabase-->>OrganizationContext: OK
    OrganizationContext->>Supabase: get_current_org_id()
    Supabase-->>OrganizationContext: Return orgId
    OrganizationContext->>OrganizationContext: Verify orgId matches
    OrganizationContext->>OrganizationContext: setLoading(false)
    OrganizationContext->>UI: Hide Loading, Show App
    Hooks->>Supabase: Load data (RLS filters by session var)
    Supabase-->>Hooks: Return filtered data
    Hooks->>UI: Render data
```

## Troubleshooting

### Problema: Tela de loading infinita

**Causa**: setSessionOrgId está retornando false sempre

**Solução**:
1. Verifique console logs
2. Confirme que `set_current_org_id` e `get_current_org_id` functions existem no Supabase
3. Execute as migrations novamente se necessário

### Problema: Dados ainda aparecem incorretamente

**Causa**: Algum hook não está aguardando o OrganizationContext

**Solução**:
1. Verifique se o hook está dentro de um componente filho do OrganizationProvider
2. Confirme que o hook não está fazendo fetch antes de `loading = false`

### Problema: "User does not have access to organization"

**Causa**: Membership não existe ou RLS está bloqueando

**Solução**:
1. Verifique se o usuário tem membership na organização
2. Execute:
   ```sql
   SELECT * FROM memberships_crmecoup WHERE user_id = '[seu-user-id]';
   ```

## Arquivos Modificados

1. **src/contexts/OrganizationContext.tsx**
   - Adicionada verificação dupla da session variable
   - Bloqueio de renderização até session variable estar pronta
   - Ordem de execução garantida
   - Feedback visual ao usuário

## Próximos Passos (Opcional)

1. **Remover window.location.reload()** na troca de organização
   - Fazer hooks reagirem à mudança de `currentOrganization`
   - Evitar refresh completo da página

2. **Adicionar retry automático** se setSessionOrgId falhar
   - Tentar 2-3 vezes antes de mostrar erro

3. **Monitorar session variable** com intervalo
   - Detectar se session variable foi perdida durante uso
   - Re-setar automaticamente se necessário
