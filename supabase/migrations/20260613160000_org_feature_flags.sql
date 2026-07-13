-- =====================================================
-- Fase 69 Plano 01: Infra de feature-flags por organization
-- Onda 0 das MELHORIAS. Aditiva: coluna nullable-safe (NOT NULL DEFAULT '{}')
-- + function de leitura. NAO cria policy de write nova: a policy
-- organizations_admin_update (20260612000003) ja cobre UPDATE da propria org
-- por owner/admin via user_has_org_access_crmecoup (sem GUC).
-- =====================================================

ALTER TABLE public.organizations_crmecoup
  ADD COLUMN IF NOT EXISTS feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.organizations_crmecoup.feature_flags IS
  'Mapa de feature flags por org { "<key>": true|false }. Default {} = tudo OFF. Lido por org_feature_enabled() no backend e useFeatureFlag() no frontend. Toggled por owner/admin em Settings > Recursos.';

CREATE OR REPLACE FUNCTION public.org_feature_enabled(p_org_id uuid, p_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    (SELECT (feature_flags ->> p_key)::boolean
       FROM public.organizations_crmecoup
      WHERE id = p_org_id),
    false
  );
$$;

COMMENT ON FUNCTION public.org_feature_enabled(uuid, text) IS
  'Retorna true se a flag p_key da org p_org_id for true; false em qualquer outro caso (flag ausente, null, org inexistente). Default-OFF.';

GRANT EXECUTE ON FUNCTION public.org_feature_enabled(uuid, text) TO authenticated, service_role;
