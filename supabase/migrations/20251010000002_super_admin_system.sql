-- Migration: Super Admin System
-- Description: Sistema de super administrador para gerenciar todas as organizações
-- Date: 2025-10-10

-- =====================================================
-- 1. TABELA DE SUPER ADMINS
-- =====================================================

CREATE TABLE IF NOT EXISTS public.super_admins_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    is_active BOOLEAN DEFAULT true,
    permissions JSONB DEFAULT '{"all": true}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    created_by UUID REFERENCES auth.users(id),
    last_login_at TIMESTAMPTZ,
    notes TEXT
);

-- Índices
CREATE INDEX idx_super_admins_user_id ON super_admins_crmecoup(user_id);
CREATE INDEX idx_super_admins_is_active ON super_admins_crmecoup(is_active) WHERE is_active = true;

-- RLS - Super admins podem ver uns aos outros
ALTER TABLE super_admins_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins can view all super admins" ON super_admins_crmecoup
FOR SELECT USING (
    EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = auth.uid() AND is_active = true
    )
);

CREATE POLICY "Super admins can manage super admins" ON super_admins_crmecoup
FOR ALL USING (
    EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = auth.uid() AND is_active = true
    )
);

-- =====================================================
-- 2. FUNÇÃO PARA VERIFICAR SE USUÁRIO É SUPER ADMIN
-- =====================================================

CREATE OR REPLACE FUNCTION is_super_admin_crmecoup(user_id_param UUID)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1 FROM super_admins_crmecoup
        WHERE user_id = user_id_param AND is_active = true
    );
$$;

-- =====================================================
-- 3. POLÍTICAS RLS MODIFICADAS PARA SUPER ADMINS
-- =====================================================

-- Organizations: Super admins podem ver todas
DROP POLICY IF EXISTS "Users can access their organizations" ON public.organizations_crmecoup;
CREATE POLICY "Users can access their organizations" ON public.organizations_crmecoup
FOR SELECT USING (
    public.user_has_org_access_crmecoup(auth.uid(), id)
    OR is_super_admin_crmecoup(auth.uid())
);

-- Super admins podem criar/editar/deletar organizações
CREATE POLICY "Super admins can manage organizations" ON public.organizations_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));

-- Memberships: Super admins podem ver todos
DROP POLICY IF EXISTS "Users can access their memberships" ON public.memberships_crmecoup;
CREATE POLICY "Users can access their memberships" ON public.memberships_crmecoup
FOR SELECT USING (
    user_id = auth.uid()
    OR public.user_has_org_access_crmecoup(auth.uid(), org_id)
    OR is_super_admin_crmecoup(auth.uid())
);

CREATE POLICY "Super admins can manage memberships" ON public.memberships_crmecoup
FOR ALL USING (is_super_admin_crmecoup(auth.uid()));

-- =====================================================
-- 4. VIEW DE ESTATÍSTICAS DE ORGANIZAÇÕES
-- =====================================================

CREATE OR REPLACE VIEW organization_stats_view AS
SELECT
    o.id as org_id,
    o.name as org_name,
    o.created_at,
    o.lead_creation_mode,
    COUNT(DISTINCT m.user_id) as total_users,
    COUNT(DISTINCT p.id) as total_pipelines,
    COUNT(DISTINCT d.id) as total_deals,
    COUNT(DISTINCT c.id) as total_contacts,
    COUNT(DISTINCT conv.id) as total_conversations,
    COUNT(DISTINCT ch.id) as total_channels,
    COALESCE(SUM(d.value), 0) as total_pipeline_value,
    COUNT(DISTINCT CASE WHEN d.created_at > NOW() - INTERVAL '30 days' THEN d.id END) as deals_last_30_days,
    COUNT(DISTINCT CASE WHEN conv.created_at > NOW() - INTERVAL '30 days' THEN conv.id END) as conversations_last_30_days
FROM organizations_crmecoup o
LEFT JOIN memberships_crmecoup m ON o.id = m.org_id
LEFT JOIN pipelines_crmecoup p ON o.id = p.org_id
LEFT JOIN deals_crmecoup d ON o.id = d.org_id
LEFT JOIN contacts_crmecoup c ON o.id = c.org_id
LEFT JOIN conversations_crmecoup conv ON o.id = conv.org_id
LEFT JOIN channels_crmecoup ch ON o.id = ch.org_id
GROUP BY o.id, o.name, o.created_at, o.lead_creation_mode;

-- Permitir super admins verem a view
GRANT SELECT ON organization_stats_view TO authenticated;

-- =====================================================
-- 5. FUNÇÃO PARA CRIAR PRIMEIRA SUPER ADMIN
-- =====================================================

CREATE OR REPLACE FUNCTION create_first_super_admin(admin_email TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    admin_user_id UUID;
    admin_count INTEGER;
BEGIN
    -- Verificar se já existe super admin
    SELECT COUNT(*) INTO admin_count FROM super_admins_crmecoup WHERE is_active = true;

    IF admin_count > 0 THEN
        RETURN 'Super admin já existe no sistema';
    END IF;

    -- Buscar usuário pelo email
    SELECT id INTO admin_user_id
    FROM auth.users
    WHERE email = admin_email
    LIMIT 1;

    IF admin_user_id IS NULL THEN
        RETURN 'Usuário não encontrado com o email: ' || admin_email;
    END IF;

    -- Criar super admin
    INSERT INTO super_admins_crmecoup (user_id, is_active, notes)
    VALUES (admin_user_id, true, 'Primeiro super admin criado automaticamente');

    RETURN 'Super admin criado com sucesso para: ' || admin_email;
END;
$$;

-- =====================================================
-- 6. TABELA DE LOGS DE AÇÕES ADMINISTRATIVAS
-- =====================================================

CREATE TABLE IF NOT EXISTS public.admin_audit_log_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_user_id UUID NOT NULL REFERENCES auth.users(id),
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL, -- 'organization', 'user', 'membership', etc.
    resource_id UUID,
    old_value JSONB,
    new_value JSONB,
    metadata JSONB DEFAULT '{}'::jsonb,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Índices para auditoria
CREATE INDEX idx_admin_audit_admin_user ON admin_audit_log_crmecoup(admin_user_id);
CREATE INDEX idx_admin_audit_resource ON admin_audit_log_crmecoup(resource_type, resource_id);
CREATE INDEX idx_admin_audit_created_at ON admin_audit_log_crmecoup(created_at DESC);

-- RLS para audit log
ALTER TABLE admin_audit_log_crmecoup ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins can view audit log" ON admin_audit_log_crmecoup
FOR SELECT USING (is_super_admin_crmecoup(auth.uid()));

CREATE POLICY "Super admins can insert audit log" ON admin_audit_log_crmecoup
FOR INSERT WITH CHECK (is_super_admin_crmecoup(auth.uid()));

-- =====================================================
-- 7. FUNÇÃO HELPER PARA REGISTRAR AÇÕES
-- =====================================================

CREATE OR REPLACE FUNCTION log_admin_action(
    action_param TEXT,
    resource_type_param TEXT,
    resource_id_param UUID,
    old_value_param JSONB DEFAULT NULL,
    new_value_param JSONB DEFAULT NULL,
    metadata_param JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    log_id UUID;
BEGIN
    -- Verificar se usuário é super admin
    IF NOT is_super_admin_crmecoup(auth.uid()) THEN
        RAISE EXCEPTION 'Apenas super admins podem registrar ações';
    END IF;

    INSERT INTO admin_audit_log_crmecoup (
        admin_user_id,
        action,
        resource_type,
        resource_id,
        old_value,
        new_value,
        metadata
    )
    VALUES (
        auth.uid(),
        action_param,
        resource_type_param,
        resource_id_param,
        old_value_param,
        new_value_param,
        metadata_param
    )
    RETURNING id INTO log_id;

    RETURN log_id;
END;
$$;

-- =====================================================
-- 8. COMENTÁRIOS E DOCUMENTAÇÃO
-- =====================================================

COMMENT ON TABLE super_admins_crmecoup IS
'Tabela de super administradores que têm acesso a todas as organizações e podem gerenciar o sistema globalmente';

COMMENT ON TABLE admin_audit_log_crmecoup IS
'Log de auditoria de todas as ações realizadas por super administradores';

COMMENT ON FUNCTION is_super_admin_crmecoup IS
'Verifica se um usuário é um super administrador ativo';

COMMENT ON FUNCTION log_admin_action IS
'Registra uma ação administrativa no log de auditoria';

COMMENT ON VIEW organization_stats_view IS
'View com estatísticas agregadas de cada organização para uso no painel administrativo';
