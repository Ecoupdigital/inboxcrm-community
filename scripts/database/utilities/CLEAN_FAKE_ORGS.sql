-- =====================================================
-- LIMPAR ORGANIZAÇÕES INCORRETAS
-- =====================================================
-- Este script identifica e remove organizações que foram criadas
-- com nomes de email (provavelmente criadas por engano)
-- =====================================================

-- STEP 1: INVESTIGAR - Ver organizações que parecem emails
SELECT
    id,
    name,
    created_at,
    (name LIKE '%@%') as is_email_format
FROM organizations_crmecoup
WHERE name LIKE '%@%'
ORDER BY created_at DESC;

-- =====================================================
-- STEP 2: BACKUP - Ver todos os dados dessas organizações
-- antes de deletar (EXECUTE ANTES DE DELETAR!)
-- =====================================================

-- Ver memberships que serão deletados
SELECT
    m.id,
    m.org_id,
    o.name as org_name,
    m.user_id,
    u.email as user_email,
    m.role
FROM memberships_crmecoup m
JOIN organizations_crmecoup o ON m.org_id = o.id
JOIN auth.users u ON m.user_id = u.id
WHERE o.name LIKE '%@%';

-- Ver deals que serão deletados
SELECT
    d.id,
    d.title,
    o.name as org_name,
    d.created_at
FROM deals_crmecoup d
JOIN organizations_crmecoup o ON d.org_id = o.id
WHERE o.name LIKE '%@%';

-- Ver conversations que serão deletadas
SELECT
    c.id,
    o.name as org_name,
    c.created_at
FROM conversations_crmecoup c
JOIN organizations_crmecoup o ON c.org_id = o.id
WHERE o.name LIKE '%@%';

-- =====================================================
-- STEP 3: DELETAR - Apagar organizações com formato de email
-- ATENÇÃO: Isso vai deletar TODOS os dados relacionados
-- (memberships, deals, conversations, etc) por causa do CASCADE
-- =====================================================

-- DESCOMENTAR A LINHA ABAIXO PARA EXECUTAR A EXCLUSÃO:
-- DELETE FROM organizations_crmecoup WHERE name LIKE '%@%';

-- =====================================================
-- STEP 4: VERIFICAÇÃO - Confirmar que deletou
-- =====================================================

SELECT
    COUNT(*) as total_orgs_restantes,
    COUNT(CASE WHEN name LIKE '%@%' THEN 1 END) as orgs_com_email
FROM organizations_crmecoup;

-- =====================================================
-- ALTERNATIVA: DELETAR ORGANIZAÇÕES ESPECÍFICAS POR ID
-- =====================================================

-- Se você quer deletar organizações específicas, use:
-- DELETE FROM organizations_crmecoup WHERE id = 'uuid-aqui';
-- DELETE FROM organizations_crmecoup WHERE id IN ('uuid-1', 'uuid-2', 'uuid-3');

-- =====================================================
-- CRIAR UMA ORGANIZAÇÃO REAL
-- =====================================================

-- Depois de limpar, você pode criar uma organização real:
/*
INSERT INTO organizations_crmecoup (name, timezone, industry, lead_creation_mode)
VALUES ('Minha Empresa', 'America/Sao_Paulo', 'technology', 'automatic')
RETURNING *;

-- Depois, adicione seu usuário como owner:
-- (substitua os UUIDs pelos valores reais)
INSERT INTO memberships_crmecoup (org_id, user_id, role)
VALUES (
    'uuid-da-organizacao-criada-acima',
    'seu-user-id',
    'owner'
);
*/
