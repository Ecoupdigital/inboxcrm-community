-- ============================================================================
-- Fix: increment_tool_execution valida org access do caller
-- ============================================================================
-- Issue: Fase 34-01 (GitHub #1)
--
-- Vulnerabilidade:
--   public.increment_tool_execution(p_org_id uuid, p_tool_name text) é
--   SECURITY DEFINER e não valida se o auth.uid() chamador tem acesso à
--   org_id passada como parametro. Isso permite que qualquer membro de
--   uma org incremente o contador de execução de uma tool em outra org,
--   caracterizando violação de tenant isolation.
--
-- Fix:
--   - Se `auth.uid()` IS NULL (service_role internal call sem JWT user) →
--     permitir (caller esperado: ai-function-executor edge function via
--     supabaseAdmin / SUPABASE_SERVICE_ROLE_KEY, que não anexa user JWT).
--   - Se `auth.uid()` IS NOT NULL (chamada autenticada via PostgREST com
--     JWT do usuário) → exigir que o usuário seja super_admin OU tenha
--     acesso à org alvo via user_has_org_access_crmecoup.
--
-- NOTA SOBRE current_user / session_user:
--   Não podemos usar current_user/session_user para identificar service_role
--   dentro de uma função SECURITY DEFINER porque ambos retornam o owner da
--   função (postgres). O sinal confiável é `auth.uid()`, que reflete o JWT
--   claim `sub` quando ele existe e é NULL caso contrário.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.increment_tool_execution(
  p_org_id uuid,
  p_tool_name text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  -- Authenticated caller path: must have access to target org or be super_admin
  IF v_caller IS NOT NULL THEN
    IF NOT (
      public.user_has_org_access_crmecoup(v_caller, p_org_id)
      OR public.is_super_admin_crmecoup(v_caller)
    ) THEN
      RAISE EXCEPTION 'access denied: user % has no access to org %', v_caller, p_org_id
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  -- v_caller IS NULL → service_role / internal call (ai-function-executor).
  -- Allowed: caller is server-side code, not a user. RLS bypass justified
  -- because no end-user identity is asserted.

  UPDATE public.ai_tools_crmecoup
  SET execution_count = COALESCE(execution_count, 0) + 1,
      last_executed_at = now()
  WHERE org_id = p_org_id
    AND name = p_tool_name;
END;
$$;

COMMENT ON FUNCTION public.increment_tool_execution(uuid, text) IS
  'Increment execution_count + update last_executed_at for an AI tool. '
  'When called by an authenticated user (auth.uid() IS NOT NULL), validates '
  'the user has access to the target org via user_has_org_access_crmecoup '
  'or is a super_admin. Service-role internal callers (auth.uid() IS NULL) '
  'are allowed without org check. Fix: Fase 34-01 (GitHub #1).';
