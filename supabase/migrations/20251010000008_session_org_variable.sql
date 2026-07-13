-- Migration: Session Variable for Current Organization
-- Description: Implementa session variable para rastrear organização ativa do usuário
-- Date: 2025-10-10

-- =====================================================
-- STEP 1: FUNÇÃO PARA SETAR ORGANIZAÇÃO ATUAL
-- =====================================================

CREATE OR REPLACE FUNCTION set_current_org_id(org_id_param UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Verificar se o usuário tem acesso a essa organização
  IF NOT user_has_org_access_crmecoup(auth.uid(), org_id_param) THEN
    RAISE EXCEPTION 'User does not have access to organization';
  END IF;

  -- Setar na sessão (false = só para a transação atual)
  PERFORM set_config('app.current_org_id', org_id_param::text, false);
END;
$$;

COMMENT ON FUNCTION set_current_org_id IS
'Define a organização ativa para a sessão atual do usuário. Valida se o usuário tem acesso.';

-- =====================================================
-- STEP 2: FUNÇÃO PARA OBTER ORGANIZAÇÃO ATUAL
-- =====================================================

CREATE OR REPLACE FUNCTION get_current_org_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Retorna a org_id da sessão, ou NULL se não estiver setada
  RETURN current_setting('app.current_org_id', true)::uuid;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

COMMENT ON FUNCTION get_current_org_id IS
'Retorna a organização ativa da sessão atual, ou NULL se não estiver definida.';

-- =====================================================
-- STEP 3: FUNÇÃO HELPER PARA RLS
-- =====================================================

CREATE OR REPLACE FUNCTION current_org_matches(org_id_param UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_org UUID;
BEGIN
  -- Pega a org_id da sessão
  current_org := current_setting('app.current_org_id', true)::uuid;

  -- Se não houver org setada, retorna false
  IF current_org IS NULL THEN
    RETURN false;
  END IF;

  -- Retorna true se a org_id bate com a sessão
  RETURN current_org = org_id_param;
EXCEPTION
  WHEN OTHERS THEN
    RETURN false;
END;
$$;

COMMENT ON FUNCTION current_org_matches IS
'Verifica se a org_id fornecida corresponde à organização ativa na sessão. Usado nas políticas RLS.';

-- =====================================================
-- STEP 4: FUNÇÃO PARA SETAR ORG AUTOMATICAMENTE NO LOGIN
-- =====================================================

CREATE OR REPLACE FUNCTION auto_set_first_org()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  first_org_id UUID;
BEGIN
  -- Buscar a primeira organização do usuário
  SELECT org_id INTO first_org_id
  FROM memberships_crmecoup
  WHERE user_id = auth.uid()
  ORDER BY created_at ASC
  LIMIT 1;

  -- Se encontrou, setar como org atual
  IF first_org_id IS NOT NULL THEN
    PERFORM set_config('app.current_org_id', first_org_id::text, false);
  END IF;
END;
$$;

COMMENT ON FUNCTION auto_set_first_org IS
'Define automaticamente a primeira organização do usuário como ativa. Chamada no login.';

-- =====================================================
-- GRANT PERMISSIONS
-- =====================================================

-- Permitir que usuários autenticados executem as funções
GRANT EXECUTE ON FUNCTION set_current_org_id(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION get_current_org_id() TO authenticated;
GRANT EXECUTE ON FUNCTION current_org_matches(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION auto_set_first_org() TO authenticated;
