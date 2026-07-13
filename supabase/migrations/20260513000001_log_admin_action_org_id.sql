-- Fase 35 P1 fix (Issue #7): log_admin_action sem org_id
--
-- Problema:
--   Plano 33-02 GAP8 flagrou que `log_admin_action` nao referencia `org_id`
--   nem na assinatura nem no body. Trilha de auditoria nao consegue ser
--   filtrada por org-alvo. Outras 8 funcoes `log_*` ja propagam org_id.
--
-- Solucao:
--   Adicionar param `p_target_org_id uuid DEFAULT NULL` ao final (backward compat).
--   Persistir em `admin_audit_log_crmecoup.target_org_id` (coluna ja existente +
--   indexada `idx_aal_target_created`). Mantem guard super_admin obrigatorio,
--   SECURITY DEFINER + search_path defensivo.

BEGIN;

-- Remove old signature pra evitar overload ambigua (chamadas sem p_target_org_id
-- resolverao pra nova assinatura via DEFAULT NULL).
DROP FUNCTION IF EXISTS public.log_admin_action(text, text, uuid, jsonb, jsonb, jsonb);

CREATE OR REPLACE FUNCTION public.log_admin_action(
  action_param          text,
  resource_type_param   text,
  resource_id_param     uuid,
  old_value_param       jsonb DEFAULT NULL,
  new_value_param       jsonb DEFAULT NULL,
  metadata_param        jsonb DEFAULT '{}'::jsonb,
  p_target_org_id       uuid  DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  log_id uuid;
BEGIN
  -- Guard: apenas super_admin pode registrar acao
  IF NOT is_super_admin_crmecoup(auth.uid()) THEN
    RAISE EXCEPTION 'log_admin_action: caller % is not super_admin', auth.uid()
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO admin_audit_log_crmecoup (
    admin_user_id,
    action,
    resource_type,
    resource_id,
    old_value,
    new_value,
    metadata,
    target_org_id
  )
  VALUES (
    auth.uid(),
    action_param,
    resource_type_param,
    resource_id_param,
    old_value_param,
    new_value_param,
    metadata_param,
    p_target_org_id
  )
  RETURNING id INTO log_id;

  RETURN log_id;
END;
$function$;

-- Grants permanecem inalterados (function ja era PUBLIC EXECUTE; guard super_admin
-- garante seguranca real). Nao revogar pra nao quebrar callers existentes.

COMMIT;
