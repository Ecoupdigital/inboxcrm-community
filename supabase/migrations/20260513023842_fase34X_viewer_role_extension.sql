-- ============================================================================
-- Fase 34-X: Viewer Role Extension
-- ============================================================================
-- Estende fix da Fase 34-03 (viewer cannot write deals_crmecoup) para outras
-- 27 tabelas org-scoped identificadas pelo audit `tests/rls/audit-viewer-role-extension.sql`.
--
-- Helper: user_has_org_role_crmecoup(p_org_id uuid, p_roles text[])
--
-- Padrao:
--  - UPDATE: owner, admin, agent + super_admin + reseller_parent
--  - DELETE: owner, admin + super_admin + reseller_parent (agent excluido)
--  - SELECT/INSERT preservados (qualquer membro org)
--
-- Estrategia: drop policies permissivas com cmd IN ('w','d','*') sem role check,
-- recriar UPDATE/DELETE com role check. Para tabelas onde a ALL era a unica
-- fonte de SELECT/INSERT, recriar essas policies tambem.
-- ============================================================================

-- Helper: dropa policies com polname dado em tabela, NOT EXISTS-safe
-- (DO blocks per-tabela mantem o script linear e auditavel)

-- ============================================================================
-- TIPO 1: tabelas com UPDATE/DELETE permissivas dedicadas
-- (boosts, channels, conversation_sla_config, interactions, message_templates,
--  scheduled_messages, tasks)
-- Estrategia: drop UPDATE/DELETE atuais, recriar com role check.
-- ============================================================================

-- boosts_crmecoup ------------------------------------------------------------
DROP POLICY IF EXISTS boosts_update ON public.boosts_crmecoup;
DROP POLICY IF EXISTS boosts_delete ON public.boosts_crmecoup;

CREATE POLICY boosts_update_role_check ON public.boosts_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY boosts_delete_role_check ON public.boosts_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- channels_crmecoup ----------------------------------------------------------
DROP POLICY IF EXISTS channels_update_policy ON public.channels_crmecoup;
DROP POLICY IF EXISTS channels_delete_policy ON public.channels_crmecoup;

CREATE POLICY channels_update_role_check ON public.channels_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY channels_delete_role_check ON public.channels_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- conversation_sla_config_crmecoup -------------------------------------------
DROP POLICY IF EXISTS csc_update ON public.conversation_sla_config_crmecoup;
DROP POLICY IF EXISTS csc_delete ON public.conversation_sla_config_crmecoup;

CREATE POLICY csc_update_role_check ON public.conversation_sla_config_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY csc_delete_role_check ON public.conversation_sla_config_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- interactions_crmecoup ------------------------------------------------------
DROP POLICY IF EXISTS "Users can update interactions from their org" ON public.interactions_crmecoup;
DROP POLICY IF EXISTS "Users can delete interactions from their org" ON public.interactions_crmecoup;

CREATE POLICY interactions_update_role_check ON public.interactions_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY interactions_delete_role_check ON public.interactions_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- message_templates_crmecoup -------------------------------------------------
DROP POLICY IF EXISTS "Users can update templates from their org" ON public.message_templates_crmecoup;
DROP POLICY IF EXISTS "Users can delete templates from their org" ON public.message_templates_crmecoup;

CREATE POLICY message_templates_update_role_check ON public.message_templates_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY message_templates_delete_role_check ON public.message_templates_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- scheduled_messages_crmecoup ------------------------------------------------
DROP POLICY IF EXISTS "Users can update scheduled messages from their org" ON public.scheduled_messages_crmecoup;
DROP POLICY IF EXISTS "Users can delete scheduled messages from their org" ON public.scheduled_messages_crmecoup;

CREATE POLICY scheduled_messages_update_role_check ON public.scheduled_messages_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY scheduled_messages_delete_role_check ON public.scheduled_messages_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- tasks_crmecoup -------------------------------------------------------------
DROP POLICY IF EXISTS "Users can update tasks from their org" ON public.tasks_crmecoup;
DROP POLICY IF EXISTS "Users can delete tasks from their org" ON public.tasks_crmecoup;

CREATE POLICY tasks_update_role_check ON public.tasks_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY tasks_delete_role_check ON public.tasks_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- ============================================================================
-- TIPO 2: Tabelas com policy FOR ALL permissiva + SELECT/INSERT dedicados
-- (ai_agent_inheritance, ai_agent_nodes, ai_agents, ai_conversation_history,
--  ai_function_calls, custom_ai_tools, conversation_views, macros, messages)
-- Estrategia: drop ALL permissiva (que cobria UPDATE/DELETE) e drop UPDATE/DELETE
-- permissivas se existirem, recriar UPDATE/DELETE com role check.
-- ============================================================================

-- ai_agent_inheritance_crmecoup ----------------------------------------------
DROP POLICY IF EXISTS "Users can manage their org agent inheritance" ON public.ai_agent_inheritance_crmecoup;

CREATE POLICY ai_agent_inheritance_update_role_check ON public.ai_agent_inheritance_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_agent_inheritance_delete_role_check ON public.ai_agent_inheritance_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- Preservar INSERT permissivo para org members (a ALL anterior tambem fazia INSERT)
CREATE POLICY ai_agent_inheritance_insert ON public.ai_agent_inheritance_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- ai_agent_nodes_crmecoup ----------------------------------------------------
DROP POLICY IF EXISTS "Users can manage their org agents" ON public.ai_agent_nodes_crmecoup;

CREATE POLICY ai_agent_nodes_update_role_check ON public.ai_agent_nodes_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_agent_nodes_delete_role_check ON public.ai_agent_nodes_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_agent_nodes_insert ON public.ai_agent_nodes_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- ai_agents_crmecoup ---------------------------------------------------------
DROP POLICY IF EXISTS "Users can manage their org agents" ON public.ai_agents_crmecoup;

CREATE POLICY ai_agents_update_role_check ON public.ai_agents_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_agents_delete_role_check ON public.ai_agents_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_agents_insert ON public.ai_agents_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- ai_conversation_history_crmecoup -------------------------------------------
-- Nota: tabela system-managed via service_role. Para auth.uid() acessar,
-- restringimos UPDATE/DELETE a owner/admin (sem agent — agentes acessam via service_role).
DROP POLICY IF EXISTS "System can manage AI conversation history" ON public.ai_conversation_history_crmecoup;

CREATE POLICY ai_conversation_history_update_role_check ON public.ai_conversation_history_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_conversation_history_delete_role_check ON public.ai_conversation_history_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_conversation_history_insert ON public.ai_conversation_history_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- ai_function_calls_crmecoup -------------------------------------------------
DROP POLICY IF EXISTS "System can manage function calls" ON public.ai_function_calls_crmecoup;

CREATE POLICY ai_function_calls_update_role_check ON public.ai_function_calls_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_function_calls_delete_role_check ON public.ai_function_calls_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_function_calls_insert ON public.ai_function_calls_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- custom_ai_tools_crmecoup ---------------------------------------------------
DROP POLICY IF EXISTS "Users can manage their org custom tools" ON public.custom_ai_tools_crmecoup;

CREATE POLICY custom_ai_tools_update_role_check ON public.custom_ai_tools_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY custom_ai_tools_delete_role_check ON public.custom_ai_tools_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY custom_ai_tools_insert ON public.custom_ai_tools_crmecoup
  FOR INSERT
  WITH CHECK (
    org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid())
  );

-- conversation_views_crmecoup ------------------------------------------------
-- Tem ALL permissiva + UPDATE/DELETE permissivas dedicadas. Drop tudo, recriar.
DROP POLICY IF EXISTS views_org_member ON public.conversation_views_crmecoup;
DROP POLICY IF EXISTS views_update ON public.conversation_views_crmecoup;
DROP POLICY IF EXISTS views_delete ON public.conversation_views_crmecoup;

CREATE POLICY views_update_role_check ON public.conversation_views_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY views_delete_role_check ON public.conversation_views_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- macros_crmecoup ------------------------------------------------------------
DROP POLICY IF EXISTS macros_org_member ON public.macros_crmecoup;
DROP POLICY IF EXISTS macros_update ON public.macros_crmecoup;
DROP POLICY IF EXISTS macros_delete ON public.macros_crmecoup;

CREATE POLICY macros_update_role_check ON public.macros_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY macros_delete_role_check ON public.macros_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- messages_crmecoup ----------------------------------------------------------
-- Drop ALL permissiva; messages_update/messages_delete ja tem role check via JOIN
-- com conversations_crmecoup, ficam intactas.
DROP POLICY IF EXISTS "Users can access current org messages" ON public.messages_crmecoup;

-- Adicionar SELECT explicito (a ALL fornecia SELECT atraves do current_org_matches)
-- O messages_select ja existe (verificado pre-migration), entao nao recriar.
-- Verificacao: SELECT polname FROM pg_policy WHERE polrelid='messages_crmecoup'::regclass AND polcmd='r'
-- → existe `messages_select` com role check via conversations. OK.

-- ============================================================================
-- TIPO 3: Tabelas FOR ALL permissivas SEM SELECT/INSERT dedicado
-- (activities, ai_custom_tools, contact_tags, crm_activities, crm_rules,
--  deal_tags, handover_logs, pipeline_rules, pipelines, sla_policies, stages)
-- Estrategia: drop ALL permissivas, recriar SELECT + INSERT + UPDATE + DELETE.
-- ============================================================================

-- activities_crmecoup --------------------------------------------------------
DROP POLICY IF EXISTS "Users can access org activities" ON public.activities_crmecoup;

CREATE POLICY activities_select ON public.activities_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY activities_insert ON public.activities_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY activities_update_role_check ON public.activities_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY activities_delete_role_check ON public.activities_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- ai_custom_tools_crmecoup ---------------------------------------------------
DROP POLICY IF EXISTS "Users can manage custom tools in their org" ON public.ai_custom_tools_crmecoup;

CREATE POLICY ai_custom_tools_select ON public.ai_custom_tools_crmecoup
  FOR SELECT
  USING (org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid()));

CREATE POLICY ai_custom_tools_insert ON public.ai_custom_tools_crmecoup
  FOR INSERT
  WITH CHECK (org_id IN (SELECT org_id FROM memberships_crmecoup WHERE user_id = auth.uid()));

CREATE POLICY ai_custom_tools_update_role_check ON public.ai_custom_tools_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY ai_custom_tools_delete_role_check ON public.ai_custom_tools_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- contact_tags_crmecoup ------------------------------------------------------
-- Junction table: agent precisa criar/remover tags em fluxo de inbox.
DROP POLICY IF EXISTS contact_tags_access ON public.contact_tags_crmecoup;

CREATE POLICY contact_tags_select ON public.contact_tags_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY contact_tags_insert ON public.contact_tags_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY contact_tags_update_role_check ON public.contact_tags_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY contact_tags_delete_role_check ON public.contact_tags_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- crm_activities_crmecoup ----------------------------------------------------
-- Tem 2 policies ALL permissivas (`activities_org_iso`, `crm_activities_access`).
DROP POLICY IF EXISTS activities_org_iso ON public.crm_activities_crmecoup;
DROP POLICY IF EXISTS crm_activities_access ON public.crm_activities_crmecoup;

CREATE POLICY crm_activities_select ON public.crm_activities_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY crm_activities_insert ON public.crm_activities_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY crm_activities_update_role_check ON public.crm_activities_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY crm_activities_delete_role_check ON public.crm_activities_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- crm_rules_crmecoup ---------------------------------------------------------
DROP POLICY IF EXISTS "Users can access org rules" ON public.crm_rules_crmecoup;

CREATE POLICY crm_rules_select ON public.crm_rules_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY crm_rules_insert ON public.crm_rules_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY crm_rules_update_role_check ON public.crm_rules_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY crm_rules_delete_role_check ON public.crm_rules_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- deal_tags_crmecoup ---------------------------------------------------------
-- Tem 2 policies ALL permissivas (`deal_tags_access`, `deal_tags_org_iso`).
-- Junction: agent precisa criar/remover.
DROP POLICY IF EXISTS deal_tags_access ON public.deal_tags_crmecoup;
DROP POLICY IF EXISTS deal_tags_org_iso ON public.deal_tags_crmecoup;

CREATE POLICY deal_tags_select ON public.deal_tags_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY deal_tags_insert ON public.deal_tags_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY deal_tags_update_role_check ON public.deal_tags_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY deal_tags_delete_role_check ON public.deal_tags_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- handover_logs_crmecoup -----------------------------------------------------
DROP POLICY IF EXISTS handover_logs_org_isolation ON public.handover_logs_crmecoup;

CREATE POLICY handover_logs_select ON public.handover_logs_crmecoup
  FOR SELECT
  USING (org_id = (SELECT get_current_org_id()));

CREATE POLICY handover_logs_insert ON public.handover_logs_crmecoup
  FOR INSERT
  WITH CHECK (org_id = (SELECT get_current_org_id()));

CREATE POLICY handover_logs_update_role_check ON public.handover_logs_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY handover_logs_delete_role_check ON public.handover_logs_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- pipeline_rules_crmecoup ----------------------------------------------------
-- Tem 2 policies ALL permissivas
DROP POLICY IF EXISTS "Users can access current org pipeline rules" ON public.pipeline_rules_crmecoup;
DROP POLICY IF EXISTS "Users can access org pipeline rules" ON public.pipeline_rules_crmecoup;

CREATE POLICY pipeline_rules_select ON public.pipeline_rules_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY pipeline_rules_insert ON public.pipeline_rules_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY pipeline_rules_update_role_check ON public.pipeline_rules_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY pipeline_rules_delete_role_check ON public.pipeline_rules_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- pipelines_crmecoup ---------------------------------------------------------
DROP POLICY IF EXISTS "Users can access current org pipelines" ON public.pipelines_crmecoup;

CREATE POLICY pipelines_select ON public.pipelines_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY pipelines_insert ON public.pipelines_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY pipelines_update_role_check ON public.pipelines_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY pipelines_delete_role_check ON public.pipelines_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- sla_policies_crmecoup ------------------------------------------------------
DROP POLICY IF EXISTS "Users can access org sla policies" ON public.sla_policies_crmecoup;

CREATE POLICY sla_policies_select ON public.sla_policies_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY sla_policies_insert ON public.sla_policies_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY sla_policies_update_role_check ON public.sla_policies_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY sla_policies_delete_role_check ON public.sla_policies_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- stages_crmecoup ------------------------------------------------------------
-- Tem 2 policies ALL permissivas
DROP POLICY IF EXISTS "Users can access current org stages" ON public.stages_crmecoup;
DROP POLICY IF EXISTS "Users can access org stages" ON public.stages_crmecoup;

CREATE POLICY stages_select ON public.stages_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY stages_insert ON public.stages_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY stages_update_role_check ON public.stages_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY stages_delete_role_check ON public.stages_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- conversation_tags_crmecoup -------------------------------------------------
-- Junction table conversation<->tags. Apareceu como gap apos primeira aplicacao.
DROP POLICY IF EXISTS conversation_tags_access ON public.conversation_tags_crmecoup;

CREATE POLICY conversation_tags_select ON public.conversation_tags_crmecoup
  FOR SELECT
  USING (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY conversation_tags_insert ON public.conversation_tags_crmecoup
  FOR INSERT
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

CREATE POLICY conversation_tags_update_role_check ON public.conversation_tags_crmecoup
  FOR UPDATE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  )
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

CREATE POLICY conversation_tags_delete_role_check ON public.conversation_tags_crmecoup
  FOR DELETE
  USING (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent'])
    OR is_super_admin_crmecoup(auth.uid())
    OR user_is_reseller_parent_of(org_id)
  );

-- ============================================================================
-- VALIDACAO POS-MIGRATION
-- ============================================================================
-- Conta policies remanescentes sem role check em todas as tabelas alvo.
-- Esperado: 0 (excluindo super_admin_full_access que JA tem role check via is_super_admin).
-- ============================================================================

DO $$
DECLARE
  v_gaps int;
  v_lista text;
BEGIN
  WITH target AS (
    SELECT unnest(ARRAY[
      'activities_crmecoup','ai_agent_inheritance_crmecoup','ai_agent_nodes_crmecoup',
      'ai_agents_crmecoup','ai_conversation_history_crmecoup','ai_custom_tools_crmecoup',
      'ai_function_calls_crmecoup','boosts_crmecoup','channels_crmecoup',
      'contact_tags_crmecoup','conversation_sla_config_crmecoup','conversation_tags_crmecoup','conversation_views_crmecoup',
      'crm_activities_crmecoup','crm_rules_crmecoup','custom_ai_tools_crmecoup',
      'deal_tags_crmecoup','handover_logs_crmecoup','interactions_crmecoup',
      'macros_crmecoup','message_templates_crmecoup','messages_crmecoup',
      'pipeline_rules_crmecoup','pipelines_crmecoup','scheduled_messages_crmecoup',
      'sla_policies_crmecoup','stages_crmecoup','tasks_crmecoup'
    ]) AS t
  )
  SELECT count(*), string_agg(DISTINCT target.t || ' / ' || pol.polname, ', ')
  INTO v_gaps, v_lista
  FROM target
  JOIN pg_policy pol ON pol.polrelid = ('public.' || target.t)::regclass
  WHERE pol.polcmd IN ('w','d','*')
    AND NOT (
      (COALESCE(pg_get_expr(pol.polqual, pol.polrelid),'') || ' ' ||
       COALESCE(pg_get_expr(pol.polwithcheck, pol.polrelid),''))
      ~* 'user_has_org_role|is_super_admin|user_is_reseller_parent|role\s*=|role\s+IN|role\s*=\s*ANY'
    );

  IF v_gaps > 0 THEN
    RAISE EXCEPTION 'Fase 34-X: ainda existem % policies sem role check: %', v_gaps, v_lista;
  END IF;

  RAISE NOTICE 'Fase 34-X: validacao OK. 0 policies write sem role check em 27 tabelas alvo.';
END $$;

-- Comentarios documentando intencao
COMMENT ON POLICY activities_update_role_check ON public.activities_crmecoup IS
  'Fase 34-X: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';
COMMENT ON POLICY tasks_update_role_check ON public.tasks_crmecoup IS
  'Fase 34-X: viewer nao pode UPDATE. owner/admin/agent + super_admin + reseller_pai.';
