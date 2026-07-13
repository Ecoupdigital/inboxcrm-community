# Setup Rápido: Painel Administrativo Master

## 🚀 Guia de Instalação em 5 Passos

### Passo 1: Aplicar Migrations

```bash
cd /Users/jonathanouteiro/crm-ecoup/inbox-deal-flow
supabase db push
```

Ou via Supabase Studio:
1. Acesse o SQL Editor
2. Cole o conteúdo de `supabase/migrations/20251010000002_super_admin_system.sql`
3. Execute

### Passo 2: Criar Primeiro Super Admin

No SQL Editor do Supabase, execute:

```sql
-- Substitua pelo seu email de usuário existente
SELECT create_first_super_admin('seu-email@exemplo.com');
```

**Importante**: O usuário deve já estar cadastrado no sistema!

Se retornar erro "Usuário não encontrado", primeiro:
1. Crie uma conta via signup
2. Depois execute a função acima

### Passo 3: Adicionar Rota no App

Em `src/App.tsx` ou onde suas rotas estão definidas:

```typescript
import { SuperAdminRoute } from '@/components/admin/SuperAdminRoute';
import OrganizationsDashboard from '@/pages/admin/OrganizationsDashboard';

// Adicionar dentro do Router:
<Route
  path="/admin/organizations"
  element={
    <SuperAdminRoute>
      <OrganizationsDashboard />
    </SuperAdminRoute>
  }
/>
```

### Passo 4: Adicionar Link no Menu (Opcional)

Se quiser adicionar no menu de navegação, em `src/components/layout/AppLayout.tsx` ou similar:

```typescript
// Só mostrar para super admins
const { isSuperAdmin } = useSuperAdmin();

{isSuperAdmin && (
  <NavLink to="/admin/organizations">
    <Shield className="h-4 w-4" />
    Painel Admin
  </NavLink>
)}
```

### Passo 5: Testar

1. Fazer logout
2. Fazer login com a conta de super admin
3. Acessar: `http://localhost:5173/admin/organizations`
4. Você deve ver o dashboard completo!

---

## ✅ Verificação Rápida

### Teste 1: Acesso Permitido
- Login com super admin
- Acesse `/admin/organizations`
- ✅ Deve mostrar dashboard

### Teste 2: Acesso Negado
- Login com usuário normal
- Acesse `/admin/organizations`
- ✅ Deve mostrar "Acesso Negado"

### Teste 3: Criar Organização
1. Clique em "Nova Organização"
2. Preencha:
   - Nome: "Empresa Teste"
   - Email do Owner: (email de usuário existente)
   - Segmento: Tecnologia
3. Clique em "Criar Organização"
4. ✅ Deve aparecer na lista

### Teste 4: Verificar Pipeline Criado
1. Faça logout
2. Login com o usuário owner da nova org
3. Acesse CRM
4. ✅ Deve ter "Pipeline de Vendas" com 4 estágios

### Teste 5: Editar Organização
1. Login como super admin
2. Clique no menu "⋮" da org
3. Selecione "Editar"
4. Mude o nome
5. ✅ Deve atualizar

### Teste 6: Excluir Organização
1. Crie uma org de teste
2. Clique no menu "⋮"
3. Selecione "Excluir"
4. Digite o nome exato
5. ✅ Deve excluir e sumir da lista

---

## 🔧 Troubleshooting

### Erro: "Função não existe"
**Solução**: A migration não foi aplicada corretamente
```bash
supabase db push --force
```

### Erro: "Usuário não encontrado"
**Solução**: O email não existe no sistema
1. Acesse `/signup`
2. Crie conta com esse email
3. Execute `create_first_super_admin()` novamente

### Erro: "Acesso negado" mesmo sendo super admin
**Solução**: Verificar se está ativo
```sql
SELECT * FROM super_admins_crmecoup WHERE user_id = auth.uid();
```

Se `is_active = false`:
```sql
UPDATE super_admins_crmecoup SET is_active = true WHERE user_id = auth.uid();
```

### Erro: "Rota não encontrada"
**Solução**: A rota não foi adicionada ao router
- Verifique se adicionou a rota no App.tsx
- Reinicie o servidor de desenvolvimento

### Erro ao criar organização: "Email não encontrado"
**Solução**: O usuário proprietário não existe
1. Crie o usuário primeiro via signup
2. Depois tente criar a organização

---

## 📝 Comandos Úteis

### Ver todos os super admins
```sql
SELECT
    sa.id,
    sa.user_id,
    u.email,
    sa.is_active,
    sa.created_at,
    sa.last_login_at
FROM super_admins_crmecoup sa
JOIN auth.users u ON sa.user_id = u.id;
```

### Ver audit log recente
```sql
SELECT
    al.*,
    u.email as admin_email
FROM admin_audit_log_crmecoup al
JOIN auth.users u ON al.admin_user_id = u.id
ORDER BY al.created_at DESC
LIMIT 20;
```

### Ver estatísticas de organização específica
```sql
SELECT * FROM organization_stats_view
WHERE org_id = 'uuid-da-organizacao';
```

### Adicionar mais super admins
```sql
INSERT INTO super_admins_crmecoup (user_id, is_active)
VALUES (
    (SELECT id FROM auth.users WHERE email = 'outro-admin@exemplo.com'),
    true
);
```

### Remover super admin
```sql
UPDATE super_admins_crmecoup
SET is_active = false
WHERE user_id = (SELECT id FROM auth.users WHERE email = 'admin@exemplo.com');
```

---

## 📞 Suporte

Se encontrar problemas:

1. **Verifique os logs do Supabase**
   - Acesse o dashboard
   - Vá em "Logs" > "Database"

2. **Verifique o console do navegador**
   - F12 > Console
   - Procure por erros em vermelho

3. **Verifique permissões RLS**
   ```sql
   SELECT * FROM pg_policies WHERE tablename LIKE '%crmecoup%';
   ```

4. **Teste a função de verificação**
   ```sql
   SELECT is_super_admin_crmecoup(auth.uid());
   ```
   Deve retornar `true` para super admins

---

## 🎉 Pronto!

Seu painel administrativo está configurado e funcionando!

Próximos passos recomendados:
1. Criar algumas organizações de teste
2. Testar criação, edição e exclusão
3. Verificar audit log
4. Configurar backup automático
5. Implementar melhorias futuras (ver PAINEL_ADMIN_MASTER.md)

**Happy Coding!** 🚀
