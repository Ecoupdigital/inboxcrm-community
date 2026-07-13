-- Migration: Harden user_is_reseller_parent_of (Fase 55-01)
-- Fecha audit #21: helper RLS frouxo deixava viewer/member/agent de org reseller
-- herdar acesso (SELECT e WRITE) as filhas via o helper.
-- Date: 2026-06-01 (arquivo: 20260605000000 = proximo slot livre apos 20260604000000)
--
-- ANTES (20260417200000 L159-176): retornava true so checando
--   organizations.parent_org_id = get_current_org_id(). Sem checar org_type da
--   org ativa nem o cargo do usuario nessa org.
--
-- DEPOIS: TRUE exige as 3 condicoes simultaneas:
--   (a) a org ativa (get_current_org_id) e org_type='reseller';
--   (b) o usuario tem membership NAO-expirado com role owner|admin|reseller_admin
--       nessa org ativa (expires_at IS NULL OR expires_at > NOW_ms);
--   (c) a filha p_child_org_id tem parent_org_id = org ativa.
--
-- PROPAGACAO: 1 definicao -> herdada por TODAS as policies que usam o helper
--   (72 total: 15 SELECT *_reseller_sees_children + 57 WRITE). Nenhuma policy recriada.
--
-- NOTA expires_at: BIGINT unix epoch ms. Filtramos no proprio helper (nao confiar
--   so no cron cleanup-expired-memberships que roda a cada 5min).
-- NOTA get_current_org_id(): le user_context_crmecoup (tabela), nao session var.

BEGIN;

CREATE OR REPLACE FUNCTION public.user_is_reseller_parent_of(p_child_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organizations_crmecoup child
    JOIN public.organizations_crmecoup parent
      ON parent.id = child.parent_org_id
    JOIN public.memberships_crmecoup m
      ON m.org_id = parent.id
     AND m.user_id = auth.uid()
    WHERE child.id = p_child_org_id
      -- (c) filha pendurada na org ATIVA do caller
      AND child.parent_org_id = (SELECT get_current_org_id())
      -- (a) org ativa e mesmo reseller
      AND parent.org_type = 'reseller'
      -- (b) cargo de gestao, membership nao-expirado
      AND m.role IN ('owner','admin','reseller_admin')
      AND (m.expires_at IS NULL
           OR m.expires_at > (EXTRACT(EPOCH FROM NOW()) * 1000)::bigint)
  );
$$;

GRANT EXECUTE ON FUNCTION public.user_is_reseller_parent_of(uuid) TO authenticated;

COMMENT ON FUNCTION public.user_is_reseller_parent_of(uuid) IS
  'Fase 55-01 (#21): TRUE so se org ativa (get_current_org_id) e org_type=reseller, '
  'o user tem membership nao-expirado com role owner/admin/reseller_admin nessa org, '
  'e p_child_org_id.parent_org_id = org ativa. Endurecido vs 20260417200000 (que so '
  'checava parentesco). Usado em policies RLS *_reseller_sees_children (SELECT) e nas '
  'WRITE da fase 34X/38 (estas removidas no 55-03).';

-- Post-check fail-fast: a nova def DEVE referenciar org_type, role e expires_at
DO $$
DECLARE v_def text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='user_is_reseller_parent_of';
  IF v_def IS NULL THEN
    RAISE EXCEPTION 'Post-check 55-01: helper sumiu';
  END IF;
  IF v_def NOT LIKE '%org_type%' OR v_def NOT LIKE '%expires_at%'
     OR v_def NOT LIKE '%reseller_admin%' THEN
    RAISE EXCEPTION 'Post-check 55-01: helper nao foi endurecido (faltou org_type/expires_at/cargo)';
  END IF;
  RAISE NOTICE 'Post-check 55-01: OK (helper endurecido: org_type+cargo+expires_at)';
END $$;

COMMIT;
