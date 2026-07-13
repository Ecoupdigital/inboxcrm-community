-- SECURITY: caller-auth + org-consistency em execute_automation_immediately.
--
-- A RPC SECURITY DEFINER execute_automation_immediately DISPARA a execução real de uma automação
-- (cria automation_executions + net.http_post p/ o automation-executor → pode enviar mensagens,
-- rodar IA = custo/ações). Tinha EXECUTE via PUBLIC (anon) e NÃO validava nada → um usuário/anon
-- chamava com p_automation_id/p_org_id ARBITRÁRIOS e executava a automação de OUTRA org
-- (ações/envios/custo não-autorizados em org alheia).
--
-- É chamada por triggers (contexto do usuário que disparou: auth.uid() = o user, que tem acesso à
-- própria org → guard passa) e por service_role (auth.uid() NULL → bypass). O guard (caller-auth +
-- org-consistency) é mais seguro que REVOKE (não quebra o caminho de trigger). Mesma classe do #260.

CREATE OR REPLACE FUNCTION public.execute_automation_immediately(p_automation_id uuid, p_org_id uuid, p_trigger_data jsonb, p_context jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_execution_id UUID;
  v_request_id BIGINT;
BEGIN
  -- SEC (caller-auth + org-consistency) — ver cabeçalho.
  IF auth.uid() IS NOT NULL AND NOT user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
    RAISE EXCEPTION 'forbidden: no access to org' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM automations_crmecoup WHERE id = p_automation_id AND org_id = p_org_id) THEN
    RAISE EXCEPTION 'forbidden: automation does not belong to org' USING ERRCODE = '42501';
  END IF;
  -- Criar registro de execução
  INSERT INTO automation_executions_crmecoup (
    automation_id,
    org_id,
    trigger_data,
    context_data,
    status
  ) VALUES (
    p_automation_id,
    p_org_id,
    p_trigger_data,
    p_context,
    'pending'
  )
  RETURNING id INTO v_execution_id;

  RAISE NOTICE '[execute_automation_immediately] Created execution % for automation %',
    v_execution_id, p_automation_id;

  -- Chamar automation-executor via HTTP IMEDIATAMENTE
  BEGIN
    v_request_id := call_automation_executor_simple(
      p_automation_id,
      v_execution_id,
      p_trigger_data,
      p_context
    );

    IF v_request_id IS NOT NULL THEN
      RAISE NOTICE '[execute_automation_immediately] HTTP request % queued for immediate execution',
        v_request_id;
    ELSE
      RAISE WARNING '[execute_automation_immediately] HTTP request returned NULL';
    END IF;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING '[execute_automation_immediately] Error calling executor: %', SQLERRM;
  END;

  RETURN v_execution_id;
END;
$function$;
