# Plano de Implementação: Sistema de Organizações

## 📊 Análise da Situação Atual

### ✅ O que JÁ existe

#### Banco de Dados
- ✅ Tabela `organizations_crmecoup` criada
- ✅ Tabela `memberships_crmecoup` com roles (owner, admin, agent, viewer)
- ✅ Sistema de RLS (Row Level Security) implementado
- ✅ Função `user_has_org_access_crmecoup()` para verificar acesso
- ✅ Todas as tabelas têm `org_id` e foreign keys corretas
- ✅ Coluna `lead_creation_mode` adicionada (recém-implementada)

#### Frontend
- ✅ Hook `useOrganization` criado (para lead_creation_mode)
- ✅ Hook `useMembers_safe` para gerenciar membros
- ✅ Sistema de permissões robusto (`PermissionsContext`)
- ✅ Componentes de gerenciamento de usuários e roles
- ✅ AuthContext para autenticação

### ❌ O que FALTA (Gaps Identificados)

#### 1. **Criação de Organização no Signup**
❌ Signup não cria organização automaticamente
❌ Signup não cria membership inicial
❌ Novo usuário não tem org_id associado
❌ Sem fluxo de onboarding para configuração inicial

#### 2. **Interface de Gerenciamento de Organização**
❌ Página de settings/organization está vazia ("Em Desenvolvimento")
❌ Não há formulário para editar nome da organização
❌ Não há configurações adicionais (logo, timezone, etc.)
❌ Sem informações sobre plano/limites

#### 3. **Contexto de Organização**
❌ Não há OrganizationContext global
❌ AuthContext não inclui informações de organização
❌ Cada hook busca org_id independentemente (ineficiente)

#### 4. **Multi-tenancy Enforcement**
❌ Alguns hooks podem não filtrar corretamente por org_id
❌ Sem validação de org_id em todos os inserts
❌ Possível vazamento de dados entre organizações

#### 5. **Onboarding**
❌ Sem wizard de configuração inicial
❌ Sem criação de pipeline padrão ao criar org
❌ Sem criação de estágios padrão
❌ Sem canal WhatsApp configurado

#### 6. **Convites e Gestão de Membros**
❌ Sistema de convites não implementado
❌ Sem e-mail de convite
❌ Usuário externo não consegue se juntar a org existente

## 🎯 Plano de Implementação Completo

### FASE 1: Criação Automática de Organização (CRÍTICO)

#### 1.1. Migration: Trigger de Criação de Organização
**Arquivo**: `supabase/migrations/YYYYMMDD_auto_create_organization.sql`

```sql
-- Criar organização automaticamente quando usuário se registra
CREATE OR REPLACE FUNCTION create_organization_for_new_user()
RETURNS TRIGGER AS $$
DECLARE
    new_org_id UUID;
    default_pipeline_id UUID;
    stage1_id UUID;
    stage2_id UUID;
    stage3_id UUID;
BEGIN
    -- Criar organização com nome baseado no email
    INSERT INTO organizations_crmecoup (name)
    VALUES (COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)) || '''s Organization')
    RETURNING id INTO new_org_id;

    -- Criar membership como owner
    INSERT INTO memberships_crmecoup (org_id, user_id, role)
    VALUES (new_org_id, NEW.id, 'owner');

    -- Criar perfil do usuário
    INSERT INTO profiles_crmecoup (user_id, nome, email)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        NEW.email
    );

    -- Criar pipeline padrão
    INSERT INTO pipelines_crmecoup (org_id, name, is_default)
    VALUES (new_org_id, 'Pipeline de Vendas', true)
    RETURNING id INTO default_pipeline_id;

    -- Criar estágios padrão
    INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position)
    VALUES
        (new_org_id, default_pipeline_id, 'Novo Lead', 0)
        RETURNING id INTO stage1_id;

    INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position)
    VALUES
        (new_org_id, default_pipeline_id, 'Em Contato', 1)
        RETURNING id INTO stage2_id;

    INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position)
    VALUES
        (new_org_id, default_pipeline_id, 'Proposta Enviada', 2)
        RETURNING id INTO stage3_id;

    INSERT INTO stages_crmecoup (org_id, pipeline_id, name, position)
    VALUES
        (new_org_id, default_pipeline_id, 'Fechado', 3);

    -- Criar regra de pipeline padrão
    INSERT INTO pipeline_rules_crmecoup (
        org_id,
        name,
        description,
        priority,
        conditions,
        target_pipeline_id,
        target_stage_id,
        is_active
    )
    VALUES (
        new_org_id,
        'Regra Padrão',
        'Todos os novos leads vão para o estágio inicial',
        0,
        '{}'::jsonb,
        default_pipeline_id,
        stage1_id,
        true
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Criar trigger
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION create_organization_for_new_user();
```

### FASE 2: Contexto de Organização Global

#### 2.1. OrganizationContext
**Arquivo**: `src/contexts/OrganizationContext.tsx`

```typescript
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface Organization {
  id: string;
  name: string;
  logo_url?: string;
  timezone?: string;
  lead_creation_mode: 'automatic' | 'manual';
  created_at: string;
  updated_at: string;
}

interface OrganizationContextType {
  organization: Organization | null;
  loading: boolean;
  error: string | null;
  updateOrganization: (data: Partial<Organization>) => Promise<void>;
  refreshOrganization: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(undefined);

export function OrganizationProvider({ children }: { children: ReactNode }) {
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  const fetchOrganization = async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      // Buscar membership do usuário
      const { data: membership, error: membershipError } = await supabase
        .from('memberships_crmecoup')
        .select('org_id')
        .eq('user_id', user.id)
        .single();

      if (membershipError) throw membershipError;

      // Buscar organização
      const { data: orgData, error: orgError } = await supabase
        .from('organizations_crmecoup')
        .select('*')
        .eq('id', membership.org_id)
        .single();

      if (orgError) throw orgError;

      setOrganization(orgData);
    } catch (err) {
      console.error('Error fetching organization:', err);
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrganization();
  }, [user]);

  const updateOrganization = async (data: Partial<Organization>) => {
    if (!organization) return;

    const { error } = await supabase
      .from('organizations_crmecoup')
      .update(data)
      .eq('id', organization.id);

    if (error) throw error;

    await fetchOrganization();
  };

  return (
    <OrganizationContext.Provider value={{
      organization,
      loading,
      error,
      updateOrganization,
      refreshOrganization: fetchOrganization
    }}>
      {children}
    </OrganizationContext.Provider>
  );
}

export function useOrganizationContext() {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error('useOrganizationContext must be used within OrganizationProvider');
  }
  return context;
}
```

#### 2.2. Integrar no App
**Arquivo**: `src/App.tsx` (modificar)

```typescript
<AuthProvider>
  <OrganizationProvider>
    <PermissionsProvider>
      <Router>
        {/* ... */}
      </Router>
    </PermissionsProvider>
  </OrganizationProvider>
</AuthProvider>
```

### FASE 3: Interface de Gerenciamento

#### 3.1. Componente OrganizationSettings
**Arquivo**: `src/components/settings/OrganizationSettings.tsx`

```typescript
import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import { Building2, Loader2, Upload } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

export function OrganizationSettings() {
  const { organization, loading, updateOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const [name, setName] = useState(organization?.name || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    try {
      setSaving(true);
      await updateOrganization({ name });
      toast({
        title: 'Organização atualizada',
        description: 'As informações foram salvas com sucesso.'
      });
    } catch (error) {
      toast({
        title: 'Erro ao salvar',
        description: 'Ocorreu um erro ao atualizar a organização.',
        variant: 'destructive'
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Informações da Organização</h2>
        <p className="text-muted-foreground">
          Gerencie as informações básicas da sua empresa
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Detalhes da Organização</CardTitle>
          <CardDescription>
            Configure o nome e a identidade visual da sua organização
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Logo */}
          <div className="space-y-2">
            <Label>Logo da Organização</Label>
            <div className="flex items-center gap-4">
              <Avatar className="h-20 w-20">
                <AvatarImage src={organization?.logo_url} />
                <AvatarFallback className="text-2xl">
                  <Building2 className="h-8 w-8" />
                </AvatarFallback>
              </Avatar>
              <Button variant="outline" size="sm">
                <Upload className="h-4 w-4 mr-2" />
                Upload Logo
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Recomendamos uma imagem quadrada de pelo menos 200x200px
            </p>
          </div>

          {/* Nome */}
          <div className="space-y-2">
            <Label htmlFor="org-name">Nome da Organização</Label>
            <Input
              id="org-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome da sua empresa"
            />
          </div>

          {/* ID (somente leitura) */}
          <div className="space-y-2">
            <Label>ID da Organização</Label>
            <Input
              value={organization?.id || ''}
              disabled
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Use este ID para integrações via API
            </p>
          </div>

          {/* Data de criação */}
          <div className="space-y-2">
            <Label>Membro desde</Label>
            <Input
              value={new Date(organization?.created_at || '').toLocaleDateString('pt-BR')}
              disabled
            />
          </div>

          {/* Botão salvar */}
          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving || name === organization?.name}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Salvar Alterações'
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Card de Estatísticas */}
      <Card>
        <CardHeader>
          <CardTitle>Estatísticas da Organização</CardTitle>
          <CardDescription>
            Informações sobre o uso da plataforma
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Usuários</p>
              <p className="text-2xl font-bold">--</p>
            </div>
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Pipelines</p>
              <p className="text-2xl font-bold">--</p>
            </div>
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Leads Ativos</p>
              <p className="text-2xl font-bold">--</p>
            </div>
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Conversas</p>
              <p className="text-2xl font-bold">--</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
```

#### 3.2. Integrar nas Settings
**Arquivo**: `src/pages/app/Settings.tsx` (modificar)

```typescript
case 'organization':
  return <OrganizationSettings />;
```

### FASE 4: Melhorias na Estrutura de Dados

#### 4.1. Migration: Campos Adicionais
**Arquivo**: `supabase/migrations/YYYYMMDD_extend_organizations.sql`

```sql
-- Adicionar campos úteis à tabela de organizações
ALTER TABLE organizations_crmecoup
ADD COLUMN IF NOT EXISTS logo_url TEXT,
ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'America/Sao_Paulo',
ADD COLUMN IF NOT EXISTS industry TEXT,
ADD COLUMN IF NOT EXISTS size TEXT,
ADD COLUMN IF NOT EXISTS website TEXT,
ADD COLUMN IF NOT EXISTS phone TEXT,
ADD COLUMN IF NOT EXISTS address_json JSONB DEFAULT '{}',
ADD COLUMN IF NOT EXISTS settings_json JSONB DEFAULT '{}';

-- Índices
CREATE INDEX IF NOT EXISTS idx_organizations_timezone
ON organizations_crmecoup(timezone);

-- Comentários
COMMENT ON COLUMN organizations_crmecoup.logo_url IS 'URL do logo da organização';
COMMENT ON COLUMN organizations_crmecoup.timezone IS 'Fuso horário da organização';
COMMENT ON COLUMN organizations_crmecoup.settings_json IS 'Configurações diversas em JSON';
```

### FASE 5: Sistema de Convites (Futuro)

#### 5.1. Migration: Tabela de Convites
**Arquivo**: `supabase/migrations/YYYYMMDD_organization_invites.sql`

```sql
CREATE TABLE organization_invites_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'agent', 'viewer')),
    invited_by UUID NOT NULL REFERENCES auth.users(id),
    token TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- RLS
ALTER TABLE organization_invites_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view org invites" ON organization_invites_crmecoup
FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY "Users can create invites" ON organization_invites_crmecoup
FOR INSERT WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
```

## 📋 Roadmap de Implementação

### Sprint 1 (Crítico - 1 semana)
- [x] ~~Análise da estrutura atual~~
- [ ] FASE 1: Trigger de criação automática de organização
- [ ] FASE 2: OrganizationContext
- [ ] Integrar OrganizationContext no App
- [ ] Testes de signup com criação de org

### Sprint 2 (Alta Prioridade - 1 semana)
- [ ] FASE 3: Interface OrganizationSettings
- [ ] FASE 4: Migration de campos adicionais
- [ ] Implementar upload de logo
- [ ] Adicionar estatísticas na tela de organização

### Sprint 3 (Média Prioridade - 2 semanas)
- [ ] FASE 5: Sistema de convites
- [ ] Edge Function para envio de convites
- [ ] Página de aceite de convite
- [ ] E-mail templates para convites

### Sprint 4 (Melhorias - 1 semana)
- [ ] Multi-organização (usuário em múltiplas orgs)
- [ ] Seletor de organização ativa
- [ ] Auditoria de acessos
- [ ] Relatórios de uso por organização

## 🔍 Validações e Testes

### Testes Essenciais

1. **Signup com Criação de Org**
   - Criar conta nova
   - Verificar que organização foi criada
   - Verificar que membership foi criado
   - Verificar que pipeline padrão foi criado
   - Verificar que usuário tem role 'owner'

2. **Acesso Multi-tenant**
   - Criar 2 orgs diferentes
   - Verificar que Org A não vê dados da Org B
   - Testar RLS em todas as tabelas
   - Verificar que queries filtram por org_id

3. **Edição de Organização**
   - Alterar nome da organização
   - Upload de logo
   - Verificar que mudanças persistem
   - Verificar que apenas owner/admin podem editar

## 🎯 Benefícios da Implementação

1. ✅ **Isolamento Total** - Dados completamente separados entre organizações
2. ✅ **Onboarding Automático** - Novo usuário já tem tudo configurado
3. ✅ **Escalabilidade** - Sistema pronto para múltiplas empresas
4. ✅ **Segurança** - RLS garante que nenhum dado vaze entre orgs
5. ✅ **UX Melhorada** - Usuário pode gerenciar sua organização facilmente
6. ✅ **Preparado para SaaS** - Base para cobrança e planos futuros

## ⚠️ Pontos de Atenção

1. **Performance**: Garantir que org_id está sempre indexado em queries
2. **Migração**: Usuários existentes precisam ser associados a orgs
3. **Testes**: Validar RLS extensivamente antes de produção
4. **Backup**: Antes de aplicar triggers, fazer backup do banco
5. **Rollback**: Ter plano de rollback caso algo dê errado

## 📚 Documentação Adicional

Criar após implementação:
- `doc/MULTI_TENANCY.md` - Guia de multi-tenancy
- `doc/ORGANIZATION_API.md` - API de organizações
- `doc/RLS_POLICIES.md` - Documentação de políticas RLS
- `doc/ONBOARDING_FLOW.md` - Fluxo de onboarding

---

**Status**: 📝 Plano Pronto para Execução
**Prioridade**: 🔴 CRÍTICA
**Complexidade**: 🟡 MÉDIA
**Tempo Estimado**: 4-5 semanas para implementação completa
