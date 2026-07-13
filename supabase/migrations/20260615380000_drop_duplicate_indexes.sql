-- PERF (linter duplicate_index): remove 10 indices REDUNDANTES (identicos a outro indice na mesma
-- tabela/colunas). Indice duplicado = custo de write dobrado (cada insert/update mantem os dois) +
-- storage, com ZERO beneficio de read (o planner usa so um). Em tabelas hot (messages, conversations,
-- memberships) o overhead de write importa.
--
-- Para cada par mantem o canonico e dropa o redundante:
--   • constraint UNIQUE/PK vs idx_ plain de mesmas colunas -> mantem a constraint, dropa o idx_ plain
--     (o indice da constraint serve os mesmos reads/FK).
--   • dois idx_ plain identicos -> dropa um.
-- Verificado def a def: colunas/predicado/unicidade conferem; nenhum dos dropados backa constraint.
-- DROP INDEX e instantaneo (tabelas pequenas); IF EXISTS idempotente.

-- memberships: dois idx_ plain identicos (mantem o sufixo _crmecoup canonico)
DROP INDEX IF EXISTS public.idx_memberships_org_id;
DROP INDEX IF EXISTS public.idx_memberships_user_id;
-- conversations: mantem a constraint unique_conversation_contact_channel
DROP INDEX IF EXISTS public.idx_conversations_contact_channel_unique;
-- messages (HOT): dois indices parciais identicos (conversation_id, created_at DESC) WHERE deleted_at IS NULL
DROP INDEX IF EXISTS public.idx_messages_not_deleted;
-- super_admins: mantem constraint _user_id_key
DROP INDEX IF EXISTS public.idx_super_admins_user_id;
-- user_context: mantem PK
DROP INDEX IF EXISTS public.idx_user_context_user_id;
-- asaas_subaccount_webhooks: mantem constraint _subaccount_id_key
DROP INDEX IF EXISTS public.idx_asaas_subaccount_webhooks_subaccount;
-- whatsapp_cloud_templates: mantem constraint _channel_id_name_language_key
DROP INDEX IF EXISTS public.idx_wacl_templates_channel_lookup;
-- ai_tool_org_overrides: mantem constraint _org_tool_uq
DROP INDEX IF EXISTS public.idx_ai_tool_overrides_org_name;
-- automation_contact_runs: mantem constraint _automation_id_contact_id_key
DROP INDEX IF EXISTS public.idx_acr_lookup;
