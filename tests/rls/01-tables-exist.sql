-- ============================================================================
-- 01-tables-exist.sql — valida que todas as tabelas esperadas existem
-- ============================================================================
\set ON_ERROR_STOP on

DO $$
DECLARE
  tbl text;
  missing text[] := ARRAY[]::text[];
  expected text[] := ARRAY[
    'activities_crmecoup','activity_types_crmecoup',
    'ai_agents_crmecoup','ai_configurations_crmecoup','ai_tools_crmecoup',
    'automation_edges_crmecoup','automation_executions_crmecoup',
    'automation_nodes_crmecoup','automations_crmecoup',
    'campaigns_crmecoup','channels_crmecoup','contacts_crmecoup',
    'conversations_crmecoup','custom_fields_crmecoup','deals_crmecoup',
    'knowledge_base_crmecoup','loss_reasons_crmecoup','macros_crmecoup',
    'memberships_crmecoup','message_templates_crmecoup','messages_crmecoup',
    'organizations_crmecoup','permissions_crmecoup','pipeline_rules_crmecoup',
    'pipelines_crmecoup','plans_ecoup','stages_crmecoup',
    'super_admins_crmecoup','tags_crmecoup'
  ];
BEGIN
  FOREACH tbl IN ARRAY expected LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = tbl) THEN
      missing := array_append(missing, tbl);
    END IF;
  END LOOP;
  IF array_length(missing, 1) > 0 THEN
    RAISE NOTICE 'FAIL: tabelas faltando: %', missing;
  END IF;
END $$;
