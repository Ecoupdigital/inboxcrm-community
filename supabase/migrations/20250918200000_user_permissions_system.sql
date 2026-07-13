-- Migration: Sistema de Permissões de Usuários
-- Description: Adiciona sistema de permissões granulares e funções de usuário
-- Date: 2025-09-18

-- =======================
-- 1. ROLES E PERMISSIONS
-- =======================

-- Tabela de funções disponíveis no sistema
CREATE TABLE IF NOT EXISTS public.user_roles_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    description TEXT,
    is_system BOOLEAN DEFAULT false, -- Roles do sistema não podem ser deletadas
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Tabela de permissões disponíveis
CREATE TABLE IF NOT EXISTS public.permissions_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE, -- Ex: 'conversations.assign', 'deals.create'
    display_name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL, -- 'dashboard', 'conversations', 'deals', etc.
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Relacionamento entre roles e permissões
CREATE TABLE IF NOT EXISTS public.role_permissions_crmecoup (
    role_id UUID NOT NULL REFERENCES user_roles_crmecoup(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions_crmecoup(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

-- =======================
-- 2. ATUALIZAR MEMBERSHIPS
-- =======================

-- Adicionar nova coluna para role customizada
ALTER TABLE public.memberships_crmecoup 
ADD COLUMN IF NOT EXISTS custom_role_id UUID REFERENCES user_roles_crmecoup(id) ON DELETE SET NULL;

-- Adicionar permissões extras individuais para usuários
CREATE TABLE IF NOT EXISTS public.user_permissions_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL, -- Referência para auth.users
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions_crmecoup(id) ON DELETE CASCADE,
    granted BOOLEAN DEFAULT true, -- true = concedida, false = negada
    granted_by UUID, -- Quem concedeu a permissão
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(user_id, org_id, permission_id)
);

-- =======================
-- 3. INSERIR PERMISSÕES
-- =======================

-- Inserir todas as permissões disponíveis
INSERT INTO public.permissions_crmecoup (name, display_name, description, category) VALUES
-- Dashboard
('dashboard.view', 'Visualizar Dashboard', 'Pode acessar e visualizar métricas do dashboard', 'dashboard'),

-- Conversas
('conversations.view', 'Visualizar Conversas', 'Pode visualizar conversas da organização', 'conversations'),
('conversations.assign', 'Atribuir Conversas', 'Pode atribuir conversas para si ou outros usuários', 'conversations'),
('conversations.delete', 'Excluir Conversas', 'Pode excluir conversas permanentemente', 'conversations'),
('conversations.create', 'Criar Conversas', 'Pode iniciar novas conversas com contatos', 'conversations'),
('conversations.edit', 'Editar Conversas', 'Pode editar status e informações das conversas', 'conversations'),

-- Contatos
('contacts.view', 'Visualizar Contatos', 'Pode visualizar lista de contatos', 'contacts'),
('contacts.create', 'Criar Contatos', 'Pode adicionar novos contatos', 'contacts'),
('contacts.edit', 'Editar Contatos', 'Pode editar informações de contatos existentes', 'contacts'),
('contacts.delete', 'Excluir Contatos', 'Pode excluir contatos permanentemente', 'contacts'),

-- Deals
('deals.view', 'Visualizar Deals', 'Pode visualizar deals no pipeline', 'deals'),
('deals.create', 'Criar Deals', 'Pode criar novos deals', 'deals'),
('deals.edit', 'Editar Deals', 'Pode editar informações dos deals', 'deals'),
('deals.move', 'Mover Deals', 'Pode mover deals entre estágios', 'deals'),
('deals.delete', 'Excluir Deals', 'Pode excluir deals permanentemente', 'deals'),

-- Pipelines
('pipelines.view', 'Visualizar Pipelines', 'Pode visualizar pipelines de vendas', 'pipelines'),
('pipelines.create', 'Criar Pipelines', 'Pode criar novos pipelines', 'pipelines'),
('pipelines.edit', 'Editar Pipelines', 'Pode editar pipelines e estágios', 'pipelines'),
('pipelines.delete', 'Excluir Pipelines', 'Pode excluir pipelines', 'pipelines'),
('pipelines.rules', 'Gerenciar Regras', 'Pode criar e editar regras de automação', 'pipelines'),

-- Canais
('channels.view', 'Visualizar Canais', 'Pode visualizar canais de comunicação', 'channels'),
('channels.create', 'Criar Canais', 'Pode adicionar novos canais', 'channels'),
('channels.edit', 'Editar Canais', 'Pode editar configurações dos canais', 'channels'),
('channels.delete', 'Excluir Canais', 'Pode excluir canais', 'channels'),

-- Configurações
('settings.view', 'Visualizar Configurações', 'Pode acessar área de configurações', 'settings'),
('settings.organization', 'Configurações da Organização', 'Pode editar configurações organizacionais', 'settings'),
('settings.users', 'Gerenciar Usuários', 'Pode gerenciar usuários e permissões', 'settings'),
('settings.billing', 'Gerenciar Cobrança', 'Pode acessar configurações de cobrança', 'settings')

ON CONFLICT (name) DO NOTHING;

-- =======================
-- 4. CRIAR ROLES PADRÃO
-- =======================

-- Inserir roles do sistema
INSERT INTO public.user_roles_crmecoup (name, display_name, description, is_system) VALUES
('administrator', 'Administrador', 'Acesso completo ao sistema, exceto cobrança', true),
('agent_full', 'Agente Completo', 'Acesso a conversas, deals, contatos e dashboard', true),
('agent_basic', 'Agente Básico', 'Acesso apenas a conversas atribuídas', true),
('viewer', 'Visualizador', 'Apenas visualização de dados', true)
ON CONFLICT (name) DO NOTHING;

-- =======================
-- 5. ASSOCIAR PERMISSÕES ÀS ROLES
-- =======================

-- Administrador: Todas as permissões exceto billing
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'administrator'
AND p.name != 'settings.billing'
ON CONFLICT DO NOTHING;

-- Agente Completo: Conversas, deals, contatos, dashboard
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'agent_full'
AND p.category IN ('dashboard', 'conversations', 'deals', 'contacts')
AND p.name NOT IN ('conversations.delete', 'deals.delete', 'contacts.delete')
ON CONFLICT DO NOTHING;

-- Agente Básico: Apenas visualização de conversas e dashboard básico
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'agent_basic'
AND p.name IN (
    'dashboard.view',
    'conversations.view',
    'conversations.edit',
    'contacts.view',
    'deals.view'
)
ON CONFLICT DO NOTHING;

-- Visualizador: Apenas visualização
INSERT INTO public.role_permissions_crmecoup (role_id, permission_id)
SELECT 
    r.id,
    p.id
FROM user_roles_crmecoup r
CROSS JOIN permissions_crmecoup p
WHERE r.name = 'viewer'
AND p.name LIKE '%.view'
ON CONFLICT DO NOTHING;

-- =======================
-- 6. FUNÇÕES AUXILIARES
-- =======================

-- Função para verificar se usuário tem permissão específica
CREATE OR REPLACE FUNCTION public.user_has_permission_crmecoup(
    user_id UUID,
    org_id UUID,
    permission_name TEXT
) RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
AS $$
    -- Verificar se é owner (sempre tem todas as permissões)
    SELECT CASE 
        WHEN EXISTS (
            SELECT 1 FROM public.memberships_crmecoup 
            WHERE memberships_crmecoup.user_id = user_has_permission_crmecoup.user_id
            AND memberships_crmecoup.org_id = user_has_permission_crmecoup.org_id
            AND role = 'owner'
        ) THEN true
        
        -- Verificar permissão via role personalizada
        WHEN EXISTS (
            SELECT 1 
            FROM public.memberships_crmecoup m
            JOIN public.role_permissions_crmecoup rp ON m.custom_role_id = rp.role_id
            JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
            WHERE m.user_id = user_has_permission_crmecoup.user_id
            AND m.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
        ) THEN true
        
        -- Verificar permissão individual concedida
        WHEN EXISTS (
            SELECT 1
            FROM public.user_permissions_crmecoup up
            JOIN public.permissions_crmecoup p ON up.permission_id = p.id
            WHERE up.user_id = user_has_permission_crmecoup.user_id
            AND up.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
            AND up.granted = true
        ) THEN true
        
        -- Verificar se tem permissão negada explicitamente
        WHEN EXISTS (
            SELECT 1
            FROM public.user_permissions_crmecoup up
            JOIN public.permissions_crmecoup p ON up.permission_id = p.id
            WHERE up.user_id = user_has_permission_crmecoup.user_id
            AND up.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
            AND up.granted = false
        ) THEN false
        
        -- Verificar via role legacy (admin = administrator)
        WHEN EXISTS (
            SELECT 1 
            FROM public.memberships_crmecoup m
            JOIN public.user_roles_crmecoup r ON r.name = 
                CASE 
                    WHEN m.role = 'admin' THEN 'administrator'
                    WHEN m.role = 'agent' THEN 'agent_full'
                    ELSE m.role
                END
            JOIN public.role_permissions_crmecoup rp ON r.id = rp.role_id
            JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
            WHERE m.user_id = user_has_permission_crmecoup.user_id
            AND m.org_id = user_has_permission_crmecoup.org_id
            AND p.name = permission_name
        ) THEN true
        
        ELSE false
    END;
$$;

-- Função para obter todas as permissões de um usuário
CREATE OR REPLACE FUNCTION public.get_user_permissions_crmecoup(
    user_id UUID,
    org_id UUID
) RETURNS TABLE(permission_name TEXT, category TEXT, granted_via TEXT)
LANGUAGE SQL
SECURITY DEFINER
AS $$
    -- Owner tem todas as permissões
    SELECT 
        p.name as permission_name,
        p.category,
        'owner' as granted_via
    FROM public.permissions_crmecoup p
    WHERE EXISTS (
        SELECT 1 FROM public.memberships_crmecoup 
        WHERE memberships_crmecoup.user_id = get_user_permissions_crmecoup.user_id
        AND memberships_crmecoup.org_id = get_user_permissions_crmecoup.org_id
        AND role = 'owner'
    )
    
    UNION
    
    -- Permissões via role personalizada
    SELECT 
        p.name as permission_name,
        p.category,
        'custom_role' as granted_via
    FROM public.memberships_crmecoup m
    JOIN public.role_permissions_crmecoup rp ON m.custom_role_id = rp.role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NOT NULL
    
    UNION
    
    -- Permissões via role legacy
    SELECT 
        p.name as permission_name,
        p.category,
        'legacy_role' as granted_via
    FROM public.memberships_crmecoup m
    JOIN public.user_roles_crmecoup r ON r.name = 
        CASE 
            WHEN m.role = 'admin' THEN 'administrator'
            WHEN m.role = 'agent' THEN 'agent_full'
            ELSE m.role
        END
    JOIN public.role_permissions_crmecoup rp ON r.id = rp.role_id
    JOIN public.permissions_crmecoup p ON rp.permission_id = p.id
    WHERE m.user_id = get_user_permissions_crmecoup.user_id
    AND m.org_id = get_user_permissions_crmecoup.org_id
    AND m.custom_role_id IS NULL
    
    UNION
    
    -- Permissões individuais concedidas
    SELECT 
        p.name as permission_name,
        p.category,
        'individual' as granted_via
    FROM public.user_permissions_crmecoup up
    JOIN public.permissions_crmecoup p ON up.permission_id = p.id
    WHERE up.user_id = get_user_permissions_crmecoup.user_id
    AND up.org_id = get_user_permissions_crmecoup.org_id
    AND up.granted = true;
$$;

-- =======================
-- 7. ÍNDICES DE PERFORMANCE
-- =======================

CREATE INDEX IF NOT EXISTS idx_user_permissions_user_org_crmecoup 
ON user_permissions_crmecoup(user_id, org_id);

CREATE INDEX IF NOT EXISTS idx_memberships_custom_role_crmecoup 
ON memberships_crmecoup(custom_role_id);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role_crmecoup 
ON role_permissions_crmecoup(role_id);

-- =======================
-- 8. RLS POLICIES
-- =======================

-- Habilitar RLS nas novas tabelas
ALTER TABLE public.user_roles_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permissions_crmecoup ENABLE ROW LEVEL SECURITY;

-- Políticas para user_roles (todos podem ver roles do sistema)
CREATE POLICY "Anyone can view system roles" ON user_roles_crmecoup
FOR SELECT USING (is_system = true);

CREATE POLICY "Org members can manage custom roles" ON user_roles_crmecoup
FOR ALL USING (
    is_system = false AND 
    public.user_has_permission_crmecoup(auth.uid(), 
        (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid() LIMIT 1),
        'settings.users'
    )
);

-- Políticas para permissions (todos podem ver)
CREATE POLICY "Anyone can view permissions" ON permissions_crmecoup
FOR SELECT USING (true);

-- Políticas para role_permissions (todos podem ver)
CREATE POLICY "Anyone can view role permissions" ON role_permissions_crmecoup
FOR SELECT USING (true);

-- Políticas para user_permissions (apenas da própria org)
CREATE POLICY "Users can manage org permissions" ON user_permissions_crmecoup
FOR ALL USING (
    public.user_has_org_access_crmecoup(auth.uid(), org_id)
);

-- =======================
-- 9. TRIGGERS
-- =======================

-- Trigger para updated_at nas roles
CREATE TRIGGER update_user_roles_updated_at_crmecoup
    BEFORE UPDATE ON user_roles_crmecoup
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column_crmecoup();

-- =======================
-- 10. COMENTÁRIOS
-- =======================

COMMENT ON TABLE public.user_roles_crmecoup IS 'Funções/roles disponíveis no sistema';
COMMENT ON TABLE public.permissions_crmecoup IS 'Permissões granulares do sistema';
COMMENT ON TABLE public.role_permissions_crmecoup IS 'Associação entre roles e permissões';
COMMENT ON TABLE public.user_permissions_crmecoup IS 'Permissões individuais concedidas/negadas a usuários';

COMMENT ON FUNCTION public.user_has_permission_crmecoup IS 'Verifica se um usuário tem uma permissão específica em uma organização';
COMMENT ON FUNCTION public.get_user_permissions_crmecoup IS 'Retorna todas as permissões de um usuário em uma organização';
