-- SECURITY (CRITICO): 7 views em public rodavam com privilegio do OWNER (postgres) por usarem o
-- default security_invoker=false. Como sao owned by postgres e leem tabelas org-scoped (_crmecoup)
-- SEM filtro proprio de org, a RLS das tabelas-base era avaliada como postgres -> BYPASSADA. Com
-- SELECT concedido a anon/authenticated, qualquer um lia dados de TODAS as orgs.
--
-- PROVADO ao vivo (RED, role anon): SELECT * FROM v_ai_conversations devolveu 161 linhas de 6 orgs
-- distintas (anon nao pertence a org nenhuma). Mesmo padrao em organization_stats_view,
-- v_delayed_messages, v_manual_conversations, v_tasks_pending, v_unified_dispatch_queue,
-- v_attendant_workload (as que deram 0 era so por tabela-base vazia agora).
--
-- Nenhuma das 7 e consultada direto por frontend/edge (so via wrapper SECURITY DEFINER, ex:
-- get_attendant_workload, que roda como postgres e filtra por p_org_id -> nao quebra com a mudanca).
--
-- Fix: security_invoker=true em todas -> a RLS das tabelas-base passa a ser avaliada como o CALLER
-- (authenticated -> so a propria org; anon -> 0 linhas). + REVOKE SELECT de anon (defesa em
-- profundidade; o app usa as wrapper functions, nao as views direto). authenticated mantido (agora
-- escopado por RLS). Validado red/green PROD (tx+rollback): anon 6 orgs -> 0; wrapper intacto.

ALTER VIEW public.organization_stats_view      SET (security_invoker = true);
ALTER VIEW public.v_ai_conversations           SET (security_invoker = true);
ALTER VIEW public.v_attendant_workload         SET (security_invoker = true);
ALTER VIEW public.v_delayed_messages           SET (security_invoker = true);
ALTER VIEW public.v_manual_conversations       SET (security_invoker = true);
ALTER VIEW public.v_tasks_pending              SET (security_invoker = true);
ALTER VIEW public.v_unified_dispatch_queue     SET (security_invoker = true);

REVOKE SELECT ON public.organization_stats_view  FROM anon;
REVOKE SELECT ON public.v_ai_conversations       FROM anon;
REVOKE SELECT ON public.v_attendant_workload     FROM anon;
REVOKE SELECT ON public.v_delayed_messages       FROM anon;
REVOKE SELECT ON public.v_manual_conversations   FROM anon;
REVOKE SELECT ON public.v_tasks_pending          FROM anon;
REVOKE SELECT ON public.v_unified_dispatch_queue FROM anon;
