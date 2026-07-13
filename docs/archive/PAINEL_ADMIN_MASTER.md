# Painel Administrativo Master - Sistema de Organizações

## 📋 Visão Geral

O **Painel Administrativo Master** é um sistema completo para gerenciamento de todas as organizações do CRM. Ele permite que super administradores tenham acesso global ao sistema, podendo criar, editar, visualizar e excluir organizações, além de monitorar estatísticas e atividades.

## 🎯 Funcionalidades

### 1. Dashboard de Organizações
- **Estatísticas Globais**
  - Total de organizações
  - Total de usuários no sistema
  - Valor total em deals
  - Deals criados nos últimos 30 dias
  - Organizações ativas

### 2. Gerenciamento de Organizações
- **Criar Nova Organização**
  - Nome da organização
  - Email do proprietário
  - Segmento de atuação
  - Fuso horário
  - Configuração automática de pipeline padrão
  - Criação automática de estágios

- **Editar Organização**
  - Alterar nome
  - Atualizar segmento
  - Modificar fuso horário
  - Alterar modo de criação de leads (automático/manual)

- **Excluir Organização**
  - Confirmação com nome da organização
  - Avisos sobre dados que serão perdidos
  - Exclusão em cascata de todos os dados relacionados

- **Visualizar Detalhes**
  - Estatísticas específicas da organização
  - Número de usuários, deals, conversas
  - Valor total no pipeline
  - Atividade nos últimos 30 dias

### 3. Sistema de Auditoria
- **Log de Ações Administrativas**
  - Registro automático de todas as ações
  - Quem realizou a ação
  - Quando foi realizada
  - Valores antigos e novos
  - Metadados adicionais (IP, user agent)

### 4. Controle de Acesso
- **Super Admins**
  - Tabela dedicada de super administradores
  - Permissões granulares via JSONB
  - Status ativo/inativo
  - Rastreamento de último login

## 🏗️ Arquitetura

### Banco de Dados

#### Tabela: `super_admins_crmecoup`
```sql
- id: UUID (PK)
- user_id: UUID (FK → auth.users)
- is_active: BOOLEAN
- permissions: JSONB
- created_at: TIMESTAMPTZ
- created_by: UUID (FK → auth.users)
- last_login_at: TIMESTAMPTZ
- notes: TEXT
```

#### Tabela: `admin_audit_log_crmecoup`
```sql
- id: UUID (PK)
- admin_user_id: UUID (FK → auth.users)
- action: TEXT
- resource_type: TEXT
- resource_id: UUID
- old_value: JSONB
- new_value: JSONB
- metadata: JSONB
- ip_address: INET
- user_agent: TEXT
- created_at: TIMESTAMPTZ
```

#### View: `organization_stats_view`
```sql
SELECT
    o.id as org_id,
    o.name as org_name,
    COUNT(DISTINCT m.user_id) as total_users,
    COUNT(DISTINCT d.id) as total_deals,
    COUNT(DISTINCT c.id) as total_contacts,
    COUNT(DISTINCT conv.id) as total_conversations,
    COALESCE(SUM(d.value), 0) as total_pipeline_value,
    ... outros campos
FROM organizations_crmecoup o
LEFT JOIN ... (várias tabelas)
GROUP BY o.id, o.name, ...
```

### Frontend

#### Estrutura de Arquivos
```
src/
├── pages/admin/
│   └── OrganizationsDashboard.tsx      # Dashboard principal
├── components/admin/
│   ├── SuperAdminRoute.tsx             # Proteção de rota
│   ├── CreateOrganizationDialog.tsx    # Modal de criação
│   ├── EditOrganizationDialog.tsx      # Modal de edição
│   └── DeleteOrganizationDialog.tsx    # Modal de exclusão
└── hooks/
    ├── useSuperAdmin.ts                # Verificação de super admin
    └── useOrganizationsAdmin.ts        # CRUD de organizações
```

### Fluxos de Dados

#### Fluxo de Criação de Organização
```
1. Super admin preenche formulário
   ↓
2. Hook valida dados
   ↓
3. Cria organização
   ↓
4. Busca usuário proprietário por email
   ↓
5. Cria membership como 'owner'
   ↓
6. Cria pipeline padrão
   ↓
7. Cria estágios padrão (4 estágios)
   ↓
8. Registra ação no audit log
   ↓
9. Atualiza dashboard
```

#### Fluxo de Exclusão de Organização
```
1. Super admin seleciona organização
   ↓
2. Dialog pede confirmação com nome
   ↓
3. Valida se nome digitado confere
   ↓
4. Busca dados antes da exclusão (audit)
   ↓
5. DELETE em organizations_crmecoup
   ↓
6. ON DELETE CASCADE deleta tudo relacionado
   ↓
7. Registra ação no audit log
   ↓
8. Atualiza dashboard
```

## 🔐 Segurança e Permissões

### Row Level Security (RLS)

#### Super Admins podem ver TUDO
```sql
-- Organizations
CREATE POLICY "Super admins can manage organizations"
ON organizations_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));

-- Memberships
CREATE POLICY "Super admins can manage memberships"
ON memberships_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));
```

#### Função de Verificação
```sql
CREATE FUNCTION is_super_admin_crmecoup(user_id UUID)
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = $1 AND is_active = true
    );
$$;
```

### Proteção de Rotas (Frontend)

```typescript
<Route path="/admin/*" element={
  <SuperAdminRoute>
    <AdminRoutes />
  </SuperAdminRoute>
} />
```

O componente `SuperAdminRoute`:
1. Verifica se usuário é super admin
2. Mostra loading enquanto verifica
3. Redireciona ou mostra "Acesso Negado" se não for super admin
4. Renderiza conteúdo se for super admin

## 📊 Estatísticas e Métricas

### Estatísticas Globais (Dashboard)
- **Total de Organizações**: Contagem de todas as orgs
- **Total de Usuários**: Soma de usuários em todas as orgs
- **Total em Deals**: Soma do valor de todos os deals
- **Deals (30 dias)**: Deals criados no último mês
- **Organizações Ativas**: Orgs com conversas nos últimos 30 dias

### Estatísticas por Organização
- **Usuários**: Quantidade de membros
- **Pipelines**: Quantidade de pipelines configurados
- **Deals**: Quantidade total de deals
- **Contatos**: Quantidade total de contatos
- **Conversas**: Quantidade total de conversas
- **Canais**: Quantidade de canais integrados
- **Valor Pipeline**: Soma do valor de todos os deals
- **Atividade (30 dias)**: Deals e conversas do último mês

## 🚀 Como Usar

### 1. Criar Primeiro Super Admin

Após aplicar as migrations, execute no SQL Editor do Supabase:

```sql
SELECT create_first_super_admin('seu-email@exemplo.com');
```

**Importante**: Substitua pelo email de um usuário já cadastrado no sistema.

### 2. Acessar o Painel Admin

1. Faça login com a conta de super admin
2. Acesse `/admin/organizations`
3. O sistema verificará automaticamente suas permissões
4. Se autorizado, você verá o dashboard completo

### 3. Criar Nova Organização

1. Clique em "Nova Organização"
2. Preencha:
   - **Nome**: Nome da empresa
   - **Email do Proprietário**: Deve ser um usuário existente
   - **Segmento** (opcional): Setor de atuação
   - **Fuso Horário**: Timezone da organização
3. Clique em "Criar Organização"
4. O sistema criará automaticamente:
   - Organização
   - Membership do proprietário
   - Pipeline padrão
   - 4 estágios iniciais

### 4. Editar Organização

1. Clique no menu "⋮" da organização
2. Selecione "Editar"
3. Modifique os campos desejados:
   - Nome
   - Segmento
   - Fuso horário
   - Modo de criação de leads
4. Clique em "Salvar Alterações"

### 5. Excluir Organização

⚠️ **ATENÇÃO**: Esta ação é IRREVERSÍVEL!

1. Clique no menu "⋮" da organização
2. Selecione "Excluir"
3. Leia os avisos sobre dados que serão perdidos
4. Digite o nome EXATO da organização para confirmar
5. Clique em "Excluir Permanentemente"

Dados excluídos incluem:
- Todos os usuários e memberships
- Todos os pipelines, estágios e deals
- Todos os contatos e conversas
- Todos os canais e integrações
- Todas as campanhas e atividades

## 🔍 Auditoria e Compliance

### Log de Ações

Todas as ações realizadas por super admins são registradas automaticamente:

```sql
SELECT * FROM admin_audit_log_crmecoup
WHERE admin_user_id = 'uuid-do-admin'
ORDER BY created_at DESC;
```

### Informações Registradas
- **Ação**: create, update, delete
- **Recurso**: organization, user, membership, etc.
- **Valores**: Estado anterior e novo (JSONB)
- **Metadados**: IP, user agent, timestamp

### Consultar Histórico de Organização

```sql
SELECT * FROM admin_audit_log_crmecoup
WHERE resource_type = 'organization'
  AND resource_id = 'uuid-da-organizacao'
ORDER BY created_at DESC;
```

## 📱 Interface do Usuário

### Dashboard Principal
```
┌─────────────────────────────────────────────────────────┐
│  Painel de Organizações                [Nova Org]       │
├─────────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐│
│  │Total Orgs│  │Usuários  │  │Deals     │  │30 dias   ││
│  │    15    │  │   142    │  │ R$ 2.5M  │  │   89     ││
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘│
├─────────────────────────────────────────────────────────┤
│  Organizações                               [Buscar...] │
│  ┌─────────────────────────────────────────────────────┐│
│  │ Empresa    │Usuários│Deals│Conversas│Valor│Modo│... ││
│  │────────────────────────────────────────────────────│ ││
│  │ Empresa A  │   12   │  45 │   890   │ 50K │Auto│⋮  ││
│  │ Empresa B  │    8   │  32 │   654   │ 38K │Manual  ││
│  │ Empresa C  │   15   │  78 │  1234   │ 98K │Auto│⋮  ││
│  └─────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────┘
```

### Modal de Criação
```
┌──────────────────────────────────────┐
│ Criar Nova Organização          [X]  │
├──────────────────────────────────────┤
│ Nome da Organização *                │
│ [____________________________]       │
│                                      │
│ Email do Proprietário *              │
│ [____________________________]       │
│ ⓘ O usuário deve estar cadastrado   │
│                                      │
│ Segmento                             │
│ [▼ Selecione o segmento     ]       │
│                                      │
│ Fuso Horário                         │
│ [▼ São Paulo (GMT-3)        ]       │
│                                      │
│           [Cancelar] [Criar Org]     │
└──────────────────────────────────────┘
```

## ⚠️ Pontos de Atenção

### Performance
- Use a view `organization_stats_view` para estatísticas
- Evite queries N+1 ao buscar dados relacionados
- Implemente paginação se tiver muitas organizações

### Segurança
- **NUNCA** exponha rotas admin sem verificação
- Sempre use `is_super_admin_crmecoup()` em queries
- Registre todas as ações no audit log
- Valide TODAS as entradas do usuário

### Backup
- **SEMPRE** faça backup antes de excluir organizações
- Considere implementar "soft delete" para organizações críticas
- Mantenha backups dos audit logs

### Compliance
- Informe usuários sobre coleta de dados (audit log)
- Respeite LGPD ao armazenar IPs e metadados
- Forneça forma de exportar dados antes da exclusão

## 🔮 Melhorias Futuras

- [ ] **Impersonation**: Super admin se passar por usuário de uma org
- [ ] **Exportação de Dados**: Exportar todos os dados de uma org antes de deletar
- [ ] **Soft Delete**: Marcar org como deletada em vez de excluir
- [ ] **Restore**: Restaurar organizações deletadas (soft delete)
- [ ] **Analytics Avançado**: Gráficos de crescimento, retenção, churn
- [ ] **Alertas**: Notificações para organizações inativas ou com problemas
- [ ] **Cobrança**: Integração com sistema de billing
- [ ] **Limites**: Controle de limites por plano (usuários, deals, etc.)
- [ ] **Webhooks Admin**: Notificações para eventos importantes
- [ ] **Bulk Actions**: Ações em massa (ex: desativar várias orgs)

## 📚 Referências

- [Migration SQL](../supabase/migrations/20251010000002_super_admin_system.sql)
- [Dashboard](../src/pages/admin/OrganizationsDashboard.tsx)
- [Hook Admin](../src/hooks/useOrganizationsAdmin.ts)
- [Proteção de Rota](../src/components/admin/SuperAdminRoute.tsx)

---

**Status**: ✅ Implementado e Pronto para Uso
**Última Atualização**: 2025-10-10
**Versão**: 1.0.0
