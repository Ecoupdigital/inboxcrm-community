-- PERF (linter unindexed_foreign_keys): adiciona indices de cobertura nas FKs das tabelas que
-- CRESCEM por org/uso. Sem indice na coluna FK, joins/filtros e CASCADE deletes fazem seq scan ->
-- degrada conforme a tabela cresce (CRM multi-tenant escalando: 500-4000+ membros / multiplas orgs).
--
-- Escopo: so as FKs em tabelas que acumulam linhas (execucoes, conversas, deals, eventos, tags, runs,
-- pagamentos, supressao). Tabelas de config minusculas (channels/stages/api_keys/sla_policies/etc)
-- ficam de fora (seq scan em <100 linhas e mais rapido que indice; indice so adiciona custo de write).
-- Tabelas pequenas agora (<2k linhas) -> CREATE INDEX e instantaneo; lock negligivel, sem CONCURRENTLY.
-- IF NOT EXISTS torna idempotente.

-- automation_executions (cresce rapido: 1 row/execucao)
CREATE INDEX IF NOT EXISTS idx_automation_executions_current_node_id ON public.automation_executions_crmecoup (current_node_id);
CREATE INDEX IF NOT EXISTS idx_automation_executions_awaiting_answer_node_id ON public.automation_executions_crmecoup (awaiting_answer_node_id);
-- ai_function_calls (1 row/tool call)
CREATE INDEX IF NOT EXISTS idx_ai_function_calls_node_execution_id ON public.ai_function_calls_crmecoup (node_execution_id);
-- conversations (core messaging; join channels + cascade)
CREATE INDEX IF NOT EXISTS idx_conversations_channel_id ON public.conversations_crmecoup (channel_id);
-- deals (core CRM; join contacts/pipelines + cascade)
CREATE INDEX IF NOT EXISTS idx_deals_contact_id ON public.deals_crmecoup (contact_id);
CREATE INDEX IF NOT EXISTS idx_deals_pipeline_id ON public.deals_crmecoup (pipeline_id);
CREATE INDEX IF NOT EXISTS idx_deals_loss_reason_id ON public.deals_crmecoup (loss_reason_id);
-- gupshup_webhook_events (eventos acumulam por org)
CREATE INDEX IF NOT EXISTS idx_gupshup_webhook_events_org_id ON public.gupshup_webhook_events_crmecoup (org_id);
-- automation_contact_runs (1 row/contato/automacao)
CREATE INDEX IF NOT EXISTS idx_automation_contact_runs_contact_id ON public.automation_contact_runs_crmecoup (contact_id);
CREATE INDEX IF NOT EXISTS idx_automation_contact_runs_org_id ON public.automation_contact_runs_crmecoup (org_id);
-- tags (M2M, crescem com contatos/deals)
CREATE INDEX IF NOT EXISTS idx_contact_tags_added_by ON public.contact_tags_crmecoup (added_by);
CREATE INDEX IF NOT EXISTS idx_conversation_tags_tag_id ON public.conversation_tags_crmecoup (tag_id);
CREATE INDEX IF NOT EXISTS idx_deal_tags_added_by ON public.deal_tags_crmecoup (added_by);
-- supressao + pagamentos (acumulam)
CREATE INDEX IF NOT EXISTS idx_suppression_list_contact_id ON public.suppression_list_crmecoup (contact_id);
CREATE INDEX IF NOT EXISTS idx_client_payments_contact_id ON public.client_payments_crmecoup (contact_id);
