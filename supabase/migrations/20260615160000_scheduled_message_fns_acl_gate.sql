-- SECURITY: endurece ACL das funcoes de scheduled-messages expostas a anon/PUBLIC.
--
-- Sweep sistematico de funcoes SECURITY DEFINER com EXECUTE pra anon (a50). Quatro funcoes da
-- familia scheduled-messages eram chamaveis por anon via PostgREST RPC:
--
--   • get_messages_ready_to_send(p_limit) — SECURITY DEFINER, SEM filtro de org e SEM guard. Faz
--     UPDATE scheduled_messages SET status='processing' ... RETURNING body, org_id, contact_id...
--     => anon podia (a) VAZAR body+org_id+contact de mensagens agendadas de TODAS as orgs e
--        (b) DoS: flipar todas as pending->processing (o worker para de re-pegar) cross-tenant.
--   • mark_message_as_sent(id, msg_id) / mark_message_as_failed(id, err) — SEM guard nenhum.
--     anon/authenticated podia forjar o status de QUALQUER mensagem de QUALQUER org.
--   • cancel_scheduled_message(id) — TEM guard, mas no formato
--       IF auth.uid() IS NOT NULL AND NOT user_has_org_access(...) THEN RAISE
--     que so barra o authenticated cross-org; anon (auth.uid() NULL) ESCAPA o guard e cancela
--     qualquer mensagem. (o guard assume que anon nao alcanca a funcao — mas anon=X alcancava.)
--
-- Estas funcoes NAO sao chamadas por ninguem no app: o worker real e a edge function
-- `process-scheduled-messages`, que opera DIRETO na tabela via service role (.from().update()),
-- nao por estas RPCs (sao dead-code legado). O cron chama `trigger_scheduled_messages()` que so
-- faz net.http_post pra edge. Logo revogar anon/authenticated nao quebra fluxo algum.
--
-- Fix: ACL (nao da pra distinguir anon de service_role por auth.uid() — ambos NULL — entao o gate
-- e por ROLE/ACL, nao por guard interno):
--   • get_messages_ready_to_send / mark_message_as_sent / mark_message_as_failed: worker puro ->
--     REVOKE PUBLIC/anon/authenticated, GRANT service_role.
--   • cancel_scheduled_message: pode ser chamada por usuario (guard de org cobre authenticated) ->
--     REVOKE PUBLIC/anon, GRANT authenticated/service_role. Remove so o vetor anon.
--
-- Validado red/green contra PROD (tx+rollback) via has_function_privilege (sem efeito colateral):
--   RED  anon=t/auth=t nas 4.
--   GREEN workers anon=f/auth=f/svc=t; cancel anon=f/auth=t/svc=t.

REVOKE ALL ON FUNCTION public.get_messages_ready_to_send(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_messages_ready_to_send(integer) TO service_role;

REVOKE ALL ON FUNCTION public.mark_message_as_sent(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_message_as_sent(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.mark_message_as_failed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_message_as_failed(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_scheduled_message(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_scheduled_message(uuid) TO authenticated, service_role;
