-- ============================================
-- ADICIONAR PERMISSÃO PARA CONFIGURAR PIPELINES
-- ============================================

-- 1. Verificar se a permissão já existe
SELECT 'VERIFICANDO PERMISSÃO:' as info;
SELECT 
    name,
    display_name,
    category
FROM permissions_crmecoup
WHERE name = 'settings.pipelines';

-- 2. Adicionar permissão se não existir
INSERT INTO permissions_crmecoup (name, display_name, description, category)
SELECT 
    'settings.pipelines',
    'Configurar Pipelines',
    'Permite configurar pipelines e regras de automação',
    'settings'
WHERE NOT EXISTS (
    SELECT 1 FROM permissions_crmecoup WHERE name = 'settings.pipelines'
);

-- 3. Adicionar permissão aos roles de admin e owner
DO $$
DECLARE
    v_permission_id UUID;
    v_admin_role_id UUID;
    v_owner_role_id UUID;
BEGIN
    -- Buscar ID da permissão
    SELECT id INTO v_permission_id
    FROM permissions_crmecoup
    WHERE name = 'settings.pipelines';

    -- Buscar IDs dos roles
    SELECT id INTO v_admin_role_id
    FROM user_roles_crmecoup
    WHERE name = 'administrator' AND is_system = true;

    SELECT id INTO v_owner_role_id
    FROM user_roles_crmecoup
    WHERE name = 'owner' AND is_system = true;

    -- Adicionar permissão ao role administrator
    IF v_admin_role_id IS NOT NULL AND v_permission_id IS NOT NULL THEN
        INSERT INTO role_permissions_crmecoup (role_id, permission_id)
        SELECT v_admin_role_id, v_permission_id
        WHERE NOT EXISTS (
            SELECT 1 FROM role_permissions_crmecoup 
            WHERE role_id = v_admin_role_id AND permission_id = v_permission_id
        );
    END IF;

    -- Adicionar permissão ao role owner (se existir)
    IF v_owner_role_id IS NOT NULL AND v_permission_id IS NOT NULL THEN
        INSERT INTO role_permissions_crmecoup (role_id, permission_id)
        SELECT v_owner_role_id, v_permission_id
        WHERE NOT EXISTS (
            SELECT 1 FROM role_permissions_crmecoup 
            WHERE role_id = v_owner_role_id AND permission_id = v_permission_id
        );
    END IF;
END $$;

-- 4. Verificar se foi adicionada corretamente
SELECT 'PERMISSÃO ADICIONADA:' as info;
SELECT 
    p.name,
    p.display_name,
    p.category,
    'Adicionada com sucesso' as status
FROM permissions_crmecoup p
WHERE p.name = 'settings.pipelines';

-- 5. Verificar roles que têm essa permissão
SELECT 'ROLES COM PERMISSÃO:' as info;
SELECT 
    r.name as role_name,
    r.display_name as role_display_name,
    p.display_name as permission_name
FROM user_roles_crmecoup r
JOIN role_permissions_crmecoup rp ON r.id = rp.role_id
JOIN permissions_crmecoup p ON rp.permission_id = p.id
WHERE p.name = 'settings.pipelines'
ORDER BY r.name;

SELECT 'CONFIGURAÇÃO CONCLUÍDA!' as resultado;
