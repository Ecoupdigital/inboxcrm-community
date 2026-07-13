-- =====================================================
-- VERIFICAR QUAIS TABELAS TÊM COLUNA org_id
-- =====================================================

SELECT
  table_name,
  column_name,
  data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name LIKE '%_crmecoup'
  AND column_name = 'org_id'
ORDER BY table_name;

-- =====================================================
-- VERIFICAR ESTRUTURA DE TABELAS ESPECÍFICAS
-- =====================================================

-- pipeline_rules
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'pipeline_rules_crmecoup'
ORDER BY ordinal_position;

-- user_roles
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'user_roles_crmecoup'
ORDER BY ordinal_position;

-- campaign_messages
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'campaign_messages_crmecoup'
ORDER BY ordinal_position;
