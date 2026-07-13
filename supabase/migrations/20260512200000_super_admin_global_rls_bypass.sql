-- Policy global pra super_admin operar em qualquer org-scoped table.
--
-- Problema: 61 tabelas com org_id, quase nenhuma tinha bypass super_admin
-- nas policies. Super_admin sem membership na org via painel admin
-- conseguia LER (algumas) via Edge Functions com service-role, mas todas
-- operacoes diretas via client JWT (edit/delete canal, contato, etc)
-- falhavam silenciosamente com RLS.
--
-- Solucao: policy unica "super_admin_full_access" FOR ALL em todas as
-- tabelas org-scoped, usando is_super_admin_crmecoup(auth.uid()) tanto
-- em USING quanto em WITH CHECK. Permissive — combina com policies
-- existentes via OR. Owner/admin via memberships continua funcionando.

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'activities_crmecoup',
    'activity_types_crmecoup',
    'ai_agent_inheritance_crmecoup',
    'ai_agent_nodes_crmecoup',
    'ai_agents_crmecoup',
    'ai_conversation_history_crmecoup',
    'ai_custom_tools_crmecoup',
    'ai_execution_logs_crmecoup',
    'ai_function_calls_crmecoup',
    'ai_tool_executions_crmecoup',
    'ai_tools_crmecoup',
    'assignment_log_crmecoup',
    'automation_executions_crmecoup',
    'automations_crmecoup',
    'boosts_crmecoup',
    'campaigns_crmecoup',
    'channels_crmecoup',
    'contact_tags_crmecoup',
    'contacts_crmecoup',
    'conversation_sla_config_crmecoup',
    'conversation_views_crmecoup',
    'conversations_crmecoup',
    'crm_activities_crmecoup',
    'crm_rules_crmecoup',
    'custom_ai_tools_crmecoup',
    'custom_fields_crmecoup',
    'custom_tool_executions_crmecoup',
    'deal_tags_crmecoup',
    'deals_crmecoup',
    'departments_crmecoup',
    'export_jobs_crmecoup',
    'handover_logs_crmecoup',
    'interactions_crmecoup',
    'knowledge_base_crmecoup',
    'lists_crmecoup',
    'loss_reasons_crmecoup',
    'macros_crmecoup',
    'memberships_crmecoup',
    'message_templates_crmecoup',
    'messages_crmecoup',
    'pipeline_rules_crmecoup',
    'pipelines_crmecoup',
    'products_crmecoup',
    'profiles_crmecoup',
    'quota_warnings_crmecoup',
    'scheduled_messages_crmecoup',
    'sla_policies_crmecoup',
    'stages_crmecoup',
    'tags_crmecoup',
    'tasks_crmecoup',
    'user_permissions_crmecoup',
    'whatsapp_cloud_templates_crmecoup',
    'working_hours_crmecoup'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'super_admin_full_access', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO authenticated USING (is_super_admin_crmecoup(auth.uid())) WITH CHECK (is_super_admin_crmecoup(auth.uid()))',
      'super_admin_full_access', tbl
    );
  END LOOP;
END $$;

-- Tabelas com policies super_admin parciais — completar com FOR ALL
-- (algumas tinham so SELECT super_admin):
DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'ai_configurations_crmecoup',
    'organizations_crmecoup',
    'audit_log_crmecoup',
    'client_payments_crmecoup',
    'reseller_master_payments_crmecoup',
    'reseller_impersonation_log_crmecoup',
    'usage_counters_crmecoup',
    'asaas_webhook_events_crmecoup',
    'asaas_subaccount_webhooks_crmecoup'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'super_admin_full_access', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO authenticated USING (is_super_admin_crmecoup(auth.uid())) WITH CHECK (is_super_admin_crmecoup(auth.uid()))',
      'super_admin_full_access', tbl
    );
  END LOOP;
END $$;
