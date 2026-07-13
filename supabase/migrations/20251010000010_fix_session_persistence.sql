-- Migration: Fix Session Variable Persistence
-- Description: Substituir session variables por tabela de contexto de usuário
-- Date: 2025-10-10
-- Problem: set_config() não persiste entre conexões no connection pool do Supabase

-- =====================================================
-- STEP 1: CRIAR TABELA PARA CONTEXTO DO USUÁRIO
-- =====================================================

CREATE TABLE IF NOT EXISTS user_context_crmecoup (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  current_org_id UUID NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE user_context_crmecoup IS
'Armazena o contexto de sessão de cada usuário, incluindo a organização ativa atual.';

-- Index para performance
CREATE INDEX IF NOT EXISTS idx_user_context_user_id ON user_context_crmecoup(user_id);
CREATE INDEX IF NOT EXISTS idx_user_context_org_id ON user_context_crmecoup(current_org_id);

-- =====================================================
-- STEP 2: RLS POLICIES PARA TABELA DE CONTEXTO
-- =====================================================

ALTER TABLE user_context_crmecoup ENABLE ROW LEVEL SECURITY;

-- Usuários só podem ver/modificar seu próprio contexto
DROP POLICY IF EXISTS "Users can manage own context" ON user_context_crmecoup;
CREATE POLICY "Users can manage own context" ON user_context_crmecoup
FOR ALL
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- =====================================================
-- STEP 3: ATUALIZAR FUNÇÃO SET_CURRENT_ORG_ID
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

  -- Inserir ou atualizar contexto do usuário
  INSERT INTO user_context_crmecoup (user_id, current_org_id, updated_at)
  VALUES (auth.uid(), org_id_param, NOW())
  ON CONFLICT (user_id)
  DO UPDATE SET
    current_org_id = org_id_param,
    updated_at = NOW();
END;
$$;

COMMENT ON FUNCTION set_current_org_id IS
'Define a organização ativa para o usuário. Persiste no banco de dados.';

-- =====================================================
-- STEP 4: ATUALIZAR FUNÇÃO GET_CURRENT_ORG_ID
-- =====================================================

CREATE OR REPLACE FUNCTION get_current_org_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  org_id UUID;
BEGIN
  -- Buscar org_id do contexto do usuário
  SELECT current_org_id INTO org_id
  FROM user_context_crmecoup
  WHERE user_id = auth.uid();

  RETURN org_id;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

COMMENT ON FUNCTION get_current_org_id IS
'Retorna a organização ativa do usuário a partir do banco de dados.';

-- =====================================================
-- STEP 5: ATUALIZAR FUNÇÃO CURRENT_ORG_MATCHES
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
  -- Buscar org_id do contexto do usuário
  SELECT current_org_id INTO current_org
  FROM user_context_crmecoup
  WHERE user_id = auth.uid();

  -- Se não houver org setada, retorna false
  IF current_org IS NULL THEN
    RETURN false;
  END IF;

  -- Retorna true se a org_id bate com a do contexto
  RETURN current_org = org_id_param;
EXCEPTION
  WHEN OTHERS THEN
    RETURN false;
END;
$$;

COMMENT ON FUNCTION current_org_matches IS
'Verifica se a org_id fornecida corresponde à organização ativa do usuário. Usado nas políticas RLS.';

-- =====================================================
-- STEP 6: ATUALIZAR FUNÇÃO AUTO_SET_FIRST_ORG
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
    INSERT INTO user_context_crmecoup (user_id, current_org_id, updated_at)
    VALUES (auth.uid(), first_org_id, NOW())
    ON CONFLICT (user_id)
    DO UPDATE SET
      current_org_id = first_org_id,
      updated_at = NOW();
  END IF;
END;
$$;

COMMENT ON FUNCTION auto_set_first_org IS
'Define automaticamente a primeira organização do usuário como ativa. Chamada no login.';

-- =====================================================
-- STEP 7: GRANT PERMISSIONS
-- =====================================================

GRANT SELECT, INSERT, UPDATE, DELETE ON user_context_crmecoup TO authenticated;
