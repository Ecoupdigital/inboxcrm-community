-- SECURITY (sweep a50 — cluster dispatcher): tranca as funcoes de DISPARO de automacao pra
-- service_role apenas. Eram SECURITY DEFINER com anon=X e SEM guard de auth.
--
-- A mais grave: trigger_automation(p_trigger_type, p_org_id, p_trigger_data, p_context) e o
-- DISPATCHER core — resolve as automacoes ativas da org e as executa (pode disparar envio REAL de
-- WhatsApp via nodes de automacao). Com anon=X via PostgREST, um anonimo podia disparar automacoes
-- de QUALQUER org (viola a REGRA DE OURO de envio + DoS + execucao arbitraria de fluxo).
--
-- Todos os callers LEGITIMOS rodam como postgres ou service_role (nenhum anon/authenticated direto):
--   • triggers de tabela trigger_automation_on_new_message/new_contact/tag_added/deal_stage_change
--     -> SECURITY DEFINER, owner postgres (verificado) -> chamam como postgres.
--   • pg_cron (comando de schedule_automation_cron: 'SELECT trigger_automation(...)') -> roda como
--     o dono do job (postgres).
--   • edge ai-function-executor -> client service_role (faz a checagem de ownership no proprio edge).
--   • edge automation-webhook -> client service_role (verificado L33-34) -> trigger_automation_webhook.
-- reprocess_real_messages_automation e test_new_message_trigger sao DEFINER/postgres, internos/manuais
-- (sem caller frontend/edge). Logo REVOKE anon+authenticated nao quebra fluxo algum: postgres (owner,
-- via triggers DEFINER e cron) e service_role retem EXECUTE.
--
-- ACL-only (sem CREATE OR REPLACE): nao executei estas funcoes em teste (disparariam automacao/envio
-- real). Validado por has_function_privilege contra PROD (tx+rollback): RED anon=t -> GREEN anon=f,
-- authenticated=f, service_role=t nas 4.

REVOKE ALL ON FUNCTION public.trigger_automation(text, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_automation(text, uuid, jsonb, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.trigger_automation_webhook(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_automation_webhook(uuid, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.reprocess_real_messages_automation(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reprocess_real_messages_automation(uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.test_new_message_trigger(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.test_new_message_trigger(uuid, uuid, uuid, text) TO service_role;
