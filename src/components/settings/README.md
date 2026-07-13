# 🔐 Sistema de Gestão de Usuários e Permissões

## 📋 Visão Geral

O sistema de gestão de usuários e permissões permite controlar o acesso granular às funcionalidades do InboxCRM. Foi projetado para ser flexível, escalável e fácil de usar.

## 🏗️ Arquitetura

### Componentes Principais

- **`UserManagement`**: Interface para gerenciar usuários da organização
- **`RoleManagement`**: Interface para criar e gerenciar funções personalizadas
- **`PermissionGuard`**: Componente para proteger UI baseado em permissões
- **`usePermissions`**: Hook principal para verificar permissões
- **`useMembers`**: Hook para gerenciar membros da organização

### Estrutura do Banco de Dados

```sql
-- Funções disponíveis
user_roles_crmecoup
├── id (UUID)
├── name (TEXT) -- Nome interno
├── display_name (TEXT) -- Nome para exibição
├── description (TEXT)
└── is_system (BOOLEAN) -- Se é função do sistema

-- Permissões disponíveis
permissions_crmecoup
├── id (UUID)
├── name (TEXT) -- Ex: 'deals.create'
├── display_name (TEXT)
├── description (TEXT)
└── category (TEXT) -- 'deals', 'conversations', etc.

-- Associação role-permissão
role_permissions_crmecoup
├── role_id (UUID)
└── permission_id (UUID)

-- Memberships estendido
memberships_crmecoup
├── custom_role_id (UUID) -- Nova coluna
└── ... (colunas existentes)

-- Permissões individuais
user_permissions_crmecoup
├── user_id (UUID)
├── org_id (UUID)
├── permission_id (UUID)
├── granted (BOOLEAN)
└── granted_by (UUID)
```

## 🎯 Funcionalidades

### 1. Funções Predefinidas

- **Administrador**: Acesso completo exceto cobrança
- **Agente Completo**: Conversas, deals, contatos, dashboard
- **Agente Básico**: Apenas conversas atribuídas
- **Visualizador**: Apenas leitura

### 2. Funções Personalizadas

- Criar funções com permissões específicas
- Atribuir usuários a funções personalizadas
- Editar permissões de funções existentes

### 3. Permissões Individuais

- Conceder/revogar permissões específicas para usuários
- Override de permissões da função
- Auditoria de quem concedeu cada permissão

## 🔧 Como Usar

### Proteger Componentes

```tsx
import { PermissionGuard } from '@/components/permissions/PermissionGuard';

// Proteger seção inteira
<PermissionGuard permission="deals.create">
  <CreateDealForm />
</PermissionGuard>

// Múltiplas permissões (OU)
<PermissionGuard permissions={["deals.view", "deals.edit"]}>
  <DealsList />
</PermissionGuard>

// Múltiplas permissões (E)
<PermissionGuard 
  permissions={["deals.create", "deals.edit"]} 
  requireAll={true}
>
  <AdvancedDealManager />
</PermissionGuard>

// Por categoria
<PermissionGuard category="settings">
  <SettingsPanel />
</PermissionGuard>
```

### Proteger Botões

```tsx
import { PermissionButton } from '@/components/permissions/PermissionGuard';

<PermissionButton permission="conversations.delete">
  <Button variant="destructive">Excluir</Button>
</PermissionButton>
```

### Verificações Programáticas

```tsx
import { usePermissions } from '@/hooks/usePermissions';

function MyComponent() {
  const { hasPermission, canAccess, isAdmin } = usePermissions();
  
  return (
    <div>
      {hasPermission('dashboard.view') && <DashboardMetrics />}
      {canAccess('settings') && <SettingsButton />}
      {isAdmin && <AdminPanel />}
    </div>
  );
}
```

## 📝 Permissões Disponíveis

### Dashboard
- `dashboard.view` - Visualizar métricas

### Conversas
- `conversations.view` - Visualizar conversas
- `conversations.assign` - Atribuir conversas
- `conversations.delete` - Excluir conversas
- `conversations.create` - Criar conversas
- `conversations.edit` - Editar conversas

### Contatos
- `contacts.view` - Visualizar contatos
- `contacts.create` - Criar contatos
- `contacts.edit` - Editar contatos
- `contacts.delete` - Excluir contatos

### Deals
- `deals.view` - Visualizar deals
- `deals.create` - Criar deals
- `deals.edit` - Editar deals
- `deals.move` - Mover deals entre estágios
- `deals.delete` - Excluir deals

### Pipelines
- `pipelines.view` - Visualizar pipelines
- `pipelines.create` - Criar pipelines
- `pipelines.edit` - Editar pipelines
- `pipelines.delete` - Excluir pipelines
- `pipelines.rules` - Gerenciar regras de automação

### Canais
- `channels.view` - Visualizar canais
- `channels.create` - Criar canais
- `channels.edit` - Editar canais
- `channels.delete` - Excluir canais

### Configurações
- `settings.view` - Acessar configurações
- `settings.organization` - Configurações organizacionais
- `settings.users` - Gerenciar usuários
- `settings.billing` - Gerenciar cobrança

## 🚀 Migração

Para aplicar as mudanças no banco de dados:

```bash
npx supabase db reset
```

Ou aplicar apenas a nova migração:

```bash
npx supabase db push
```

## 🔍 Funções Auxiliares do Banco

### Verificar Permissão
```sql
SELECT public.user_has_permission_crmecoup(
  'user-uuid', 
  'org-uuid', 
  'deals.create'
);
```

### Obter Todas as Permissões
```sql
SELECT * FROM public.get_user_permissions_crmecoup(
  'user-uuid', 
  'org-uuid'
);
```

## 🎨 Interface do Usuário

### Acessar Gestão de Usuários
1. Vá para Configurações
2. Clique em "Usuários" no menu lateral
3. Adicione, edite ou remova usuários

### Acessar Gestão de Funções
1. Vá para Configurações  
2. Clique em "Funções" no menu lateral
3. Crie funções personalizadas com permissões específicas

## 🔒 Segurança

- **Row Level Security (RLS)** ativo em todas as tabelas
- **Verificação de permissões** no nível do banco de dados
- **Auditoria** de concessão/revogação de permissões
- **Isolamento por organização** mantido

## 📈 Escalabilidade

- Sistema preparado para **múltiplas organizações**
- **Cache de permissões** no frontend
- **Funções do banco otimizadas** com índices
- **Estrutura extensível** para novas permissões

## 🐛 Troubleshooting

### Permissão Negada
1. Verifique se o usuário tem a permissão necessária
2. Confirme se está na organização correta
3. Verifique se a função tem as permissões corretas

### Função Não Aparece
1. Confirme se a função não é do sistema (system roles são especiais)
2. Verifique se o usuário tem permissão `settings.users`
3. Recarregue os dados do hook

### Performance
1. As permissões são cacheadas no frontend
2. Use `fetchCurrentUserPermissions()` para atualizar
3. Evite verificações desnecessárias em loops
