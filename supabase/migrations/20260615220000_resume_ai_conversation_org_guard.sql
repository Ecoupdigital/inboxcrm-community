-- SECURITY (sweep a50 follow-up): caller-guard de org em resume_ai_conversation.
--
-- resume_ai_conversation(p_conversation_id, p_user_id) e SECURITY DEFINER e fazia UPDATE em
-- conversations_crmecoup (is_ai_enabled=true, limpa handover) SEM checar a org do recurso. anon ja
-- foi revogado em #271, mas um authenticated de outra org podia retomar a IA de uma conversa de
-- QUALQUER org (IDOR write cross-tenant). Espelha o guard dos irmaos return_to_ai /
-- request_handover_to_human (#262): authenticated cross-org -> RAISE; service_role (auth.uid() NULL)
-- e o caller da propria org passam. Logica de status preservada identica.
--
-- Validado contra PROD (tx+rollback): outsider -> RAISE 42501 (antes do UPDATE, sem efeito colateral);
-- membro -> user_has_org_access=true (guard passa). NAO executei o caminho de UPDATE (ha triggers de
-- webhook em conversations_crmecoup -> evita qualquer disparo, REGRA DE OURO).

CREATE OR REPLACE FUNCTION public.resume_ai_conversation(p_conversation_id uuid, p_user_id uuid)
 RETURNS TABLE(success boolean, message text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
DECLARE
  v_org_id uuid;
  current_ai_status BOOLEAN;
BEGIN
  SELECT org_id, is_ai_enabled INTO v_org_id, current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF v_org_id IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada';
    RETURN;
  END IF;

  -- Guard: authenticated so na propria org; service_role (auth.uid() NULL) e own-org passam.
  IF auth.uid() IS NOT NULL AND NOT public.user_has_org_access_crmecoup(auth.uid(), v_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to conversation org' USING ERRCODE = '42501';
  END IF;

  IF current_ai_status = true THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo AI';
    RETURN;
  END IF;

  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = true,
    handover_reason = NULL,
    handed_over_at = NULL,
    handed_over_by = NULL
  WHERE id = p_conversation_id;

  RETURN QUERY SELECT true, 'Conversa retomada pela AI';
END;
$function$;
