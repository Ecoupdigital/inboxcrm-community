-- SECURITY (sweep a50): fecha 4 funcoes SECURITY DEFINER de automacao expostas a anon.
--
--   • get_automation_full_data(p_automation_id) — SEM guard. Retorna a automacao COMPLETA
--     (automation + nodes + edges, incluindo trigger_config / node config / canvas_data, que podem
--     conter URLs de webhook, endpoints, codigo JS e segredos embutidos em nodes) de QUALQUER
--     automacao por id, cross-org (bypassa RLS). anon ou qualquer authenticated podia ler a logica
--     de automacao de outra org. => GUARD adicionado.
--   • clone_automation(p_automation_id, ...) — guard no formato
--       IF auth.uid() IS NOT NULL AND NOT user_has_org_access(...) THEN RAISE
--     so barra authenticated cross-org; anon (auth.uid() NULL) ESCAPA e clona automacao de
--     qualquer org (polui a org-vitima com duplicatas). => REVOKE anon (guard cobre authenticated).
--   • schedule_automation_cron / unschedule_automation_cron — chamam cron.schedule/unschedule e
--     rodam como postgres (SECURITY DEFINER). anon-callable permitia criar/remover jobs pg_cron de
--     automacoes de qualquer org (DoS de disponibilidade / agendar trigger de vitima). Sao helpers
--     INTERNOS chamados so pelo trigger manage_automation_cron_lifecycle (SECURITY DEFINER, owner
--     postgres) — nenhum caller frontend/edge. => REVOKE anon+authenticated, GRANT service_role
--     (o trigger roda como postgres, que retem EXECUTE como owner; nada quebra).
--
-- get_automation_full_data: caller real e o frontend (useAutomations.ts getAutomationWithDetails),
-- authenticated, passando automacao da propria org. O guard:
--   - anon (auth.uid() NULL) -> RAISE forbidden.
--   - authenticated cross-org OU automacao inexistente -> RETURN NULL (resposta uniforme: sem
--     oraculo de existencia; o frontend ja trata null como "nao encontrado", ver comentario em
--     useAutomations.ts:253).
--   - authenticated da propria org -> dados.
-- Validado red/green contra PROD (tx+rollback): RED anon=dados -> GREEN anon=RAISE,
-- membro-da-org=dados, outsider=NULL. ACL validada via has_function_privilege.

CREATE OR REPLACE FUNCTION public.get_automation_full_data(p_automation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
  v_org_id uuid;
  v_result JSONB;
BEGIN
  -- Guard: bloqueia anon; cross-org/inexistente responde uniforme (NULL) sem vazar existencia.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT org_id INTO v_org_id FROM public.automations_crmecoup WHERE id = p_automation_id;
  IF v_org_id IS NULL OR NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'automation', row_to_json(a.*),
    'nodes', (
      SELECT jsonb_agg(row_to_json(n.*))
      FROM public.automation_nodes_crmecoup n
      WHERE n.automation_id = p_automation_id
    ),
    'edges', (
      SELECT jsonb_agg(row_to_json(e.*))
      FROM public.automation_edges_crmecoup e
      WHERE e.automation_id = p_automation_id
    )
  ) INTO v_result
  FROM public.automations_crmecoup a
  WHERE a.id = p_automation_id;

  RETURN v_result;
END;
$function$;

-- ACL: get_automation_full_data so authenticated/service_role (defesa em profundidade alem do guard).
REVOKE ALL ON FUNCTION public.get_automation_full_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_automation_full_data(uuid) TO authenticated, service_role;

-- clone_automation: guard interno cobre authenticated cross-org; remove so o vetor anon.
REVOKE ALL ON FUNCTION public.clone_automation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clone_automation(uuid, text) TO authenticated, service_role;

-- cron helpers: internos (trigger SECURITY DEFINER owner postgres) -> so service_role.
REVOKE ALL ON FUNCTION public.schedule_automation_cron(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_automation_cron(uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.unschedule_automation_cron(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unschedule_automation_cron(uuid) TO service_role;
