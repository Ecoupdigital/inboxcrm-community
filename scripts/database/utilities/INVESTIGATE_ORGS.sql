-- =====================================================
-- INVESTIGAR ORGANIZAÇÕES E MEMBERSHIPS
-- =====================================================

-- Ver todas as organizações
SELECT
    id,
    name,
    created_at,
    lead_creation_mode,
    timezone,
    industry
FROM organizations_crmecoup
ORDER BY created_at DESC;

-- Ver todos os memberships (quem pertence a qual org)
SELECT
    m.id,
    m.org_id,
    o.name as org_name,
    m.user_id,
    u.email as user_email,
    m.role,
    m.created_at
FROM memberships_crmecoup m
JOIN organizations_crmecoup o ON m.org_id = o.id
JOIN auth.users u ON m.user_id = u.id
ORDER BY m.created_at DESC;

-- Ver quantos usuários cada organização tem
SELECT
    o.name as organizacao,
    COUNT(m.user_id) as total_usuarios
FROM organizations_crmecoup o
LEFT JOIN memberships_crmecoup m ON o.id = m.org_id
GROUP BY o.id, o.name
ORDER BY total_usuarios DESC;

-- Ver usuários sem organização
SELECT
    u.id,
    u.email,
    u.created_at
FROM auth.users u
WHERE NOT EXISTS (
    SELECT 1 FROM memberships_crmecoup m
    WHERE m.user_id = u.id
)
ORDER BY u.created_at DESC;
