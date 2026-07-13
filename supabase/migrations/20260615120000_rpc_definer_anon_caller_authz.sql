-- SECURITY: caller-auth nas RPCs SECURITY DEFINER restantes da classe RPC-definer-anon (#260/#261).
-- request_handover_to_human, return_to_ai, cancel_scheduled_message, clone_automation: SECURITY
-- DEFINER, EXECUTE via PUBLIC (anon), sem caller-auth → user/anon mutava recurso de OUTRA org
-- (handover/return em conversa alheia, cancel de scheduled alheio, clone de automação alheia).
-- Guard (não REVOKE — preserva frontend/edge): forbidden se o recurso existe numa org sem acesso.
-- Service role (auth.uid NULL) bypassa; recurso inexistente segue p/ o not-found gracioso da função.

CREATE OR REPLACE FUNCTION public.request_handover_to_human(p_conversation_id uuid, p_reason text DEFAULT 'Cliente solicitou atendimento humano'::text)
 RETURNS TABLE(success boolean, message text, conversation_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  current_ai_status BOOLEAN;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.conversations_crmecoup WHERE id = p_conversation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  -- Verificar status atual
  SELECT is_ai_enabled INTO current_ai_status
  FROM conversations_crmecoup
  WHERE id = p_conversation_id;

  IF current_ai_status IS NULL THEN
    RETURN QUERY SELECT false, 'Conversa não encontrada', p_conversation_id;
    RETURN;
  END IF;

  IF current_ai_status = false THEN
    RETURN QUERY SELECT false, 'Conversa já está em modo manual', p_conversation_id;
    RETURN;
  END IF;

  -- Fazer handover
  UPDATE conversations_crmecoup
  SET
    is_ai_enabled = false,
    handover_reason = p_reason,
    handed_over_at = NOW(),
    handed_over_by = NULL -- AI solicitou
  WHERE id = p_conversation_id;

  -- TODO: Aqui poderia disparar notificação para agentes disponíveis
  -- via webhook ou sistema de notificações

  RETURN QUERY SELECT true, 'Handover realizado com sucesso', p_conversation_id;
END;
$function$

;

CREATE OR REPLACE FUNCTION public.return_to_ai(p_conversation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org_id UUID;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.conversations_crmecoup WHERE id = p_conversation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  UPDATE conversations_crmecoup
     SET is_ai_enabled = true,
         assignee_id = NULL,
         handover_reason = NULL,
         handed_over_at = NULL,
         handed_over_by = NULL,
         temporarily_ai_due_to_no_attendant = false
   WHERE id = p_conversation_id
   RETURNING org_id INTO v_org_id;

  RETURN v_org_id IS NOT NULL;
END;
$function$

;

CREATE OR REPLACE FUNCTION public.cancel_scheduled_message(p_scheduled_message_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  current_status TEXT;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.scheduled_messages_crmecoup WHERE id = p_scheduled_message_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO current_status
  FROM scheduled_messages_crmecoup
  WHERE id = p_scheduled_message_id;

  -- Só pode cancelar se ainda não foi enviada
  IF current_status IN ('pending', 'failed') THEN
    UPDATE scheduled_messages_crmecoup
    SET status = 'cancelled'
    WHERE id = p_scheduled_message_id;
    RETURN TRUE;
  ELSE
    RETURN FALSE;
  END IF;
END;
$function$

;

CREATE OR REPLACE FUNCTION public.clone_automation(p_automation_id uuid, p_new_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_new_automation_id UUID;
  v_original_name TEXT;
  v_node_mapping JSONB := '{}';
  v_old_node_id UUID;
  v_new_node_id UUID;
BEGIN
  -- SEC (classe #260/#261): caller precisa ter acesso à org do recurso.
  IF auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.automations_crmecoup WHERE id = p_automation_id AND NOT user_has_org_access_crmecoup(auth.uid(), org_id)) THEN
    RAISE EXCEPTION 'forbidden: no access to resource org' USING ERRCODE = '42501';
  END IF;
  -- Buscar nome original
  SELECT name INTO v_original_name FROM automations_crmecoup WHERE id = p_automation_id;

  -- Criar nova automação (cópia)
  INSERT INTO automations_crmecoup (
    org_id, name, description, is_active, trigger_type, trigger_config, canvas_data, created_by
  )
  SELECT
    org_id,
    COALESCE(p_new_name, v_original_name || ' (Cópia)'),
    description,
    false, -- Sempre inativa ao clonar
    trigger_type,
    trigger_config,
    canvas_data,
    auth.uid()
  FROM automations_crmecoup
  WHERE id = p_automation_id
  RETURNING id INTO v_new_automation_id;

  -- Clonar nós e criar mapeamento
  FOR v_old_node_id IN
    SELECT id FROM automation_nodes_crmecoup WHERE automation_id = p_automation_id
  LOOP
    INSERT INTO automation_nodes_crmecoup (
      automation_id, node_type, node_subtype, label, config, position_x, position_y
    )
    SELECT
      v_new_automation_id, node_type, node_subtype, label, config, position_x + 50, position_y + 50
    FROM automation_nodes_crmecoup
    WHERE id = v_old_node_id
    RETURNING id INTO v_new_node_id;

    -- Adicionar ao mapeamento
    v_node_mapping := v_node_mapping || jsonb_build_object(v_old_node_id::text, v_new_node_id);
  END LOOP;

  -- Clonar edges com IDs mapeados
  INSERT INTO automation_edges_crmecoup (
    automation_id, source_node_id, target_node_id, source_handle, target_handle, condition_type, label
  )
  SELECT
    v_new_automation_id,
    (v_node_mapping->>source_node_id::text)::UUID,
    (v_node_mapping->>target_node_id::text)::UUID,
    source_handle,
    target_handle,
    condition_type,
    label
  FROM automation_edges_crmecoup
  WHERE automation_id = p_automation_id;

  RETURN v_new_automation_id;
END;
$function$

;

