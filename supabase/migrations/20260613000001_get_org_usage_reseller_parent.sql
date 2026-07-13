-- Fase 66-01 bug 11 (ADMIN-04/06): drawer "uso" do painel reseller sempre
-- retorna Forbidden. O gate da funcao so aceitava super_admin. Estende
-- para aceitar tambem o reseller PAI da org consultada, via helper
-- user_is_reseller_parent_of (fase 55, 20260605000000): exige org ativa
-- = pai reseller + membership owner/admin/reseller_admin nao-expirado.
-- NAO abre para membros da propria org (escopo minimo necessario).
CREATE OR REPLACE FUNCTION public.get_org_usage(p_org_id uuid)
RETURNS SETOF public.v_org_usage_crmecoup
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (
    EXISTS (
      SELECT 1 FROM public.super_admins_crmecoup
      WHERE user_id = auth.uid() AND is_active = true
    )
    OR public.user_is_reseller_parent_of(p_org_id)
  ) THEN
    RAISE EXCEPTION 'Forbidden: super admin or parent reseller only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT * FROM public.v_org_usage_crmecoup WHERE org_id = p_org_id;
END;
$$;

COMMENT ON FUNCTION public.get_org_usage(uuid) IS
  'Uso agregado de uma org. Gate: super_admin ativo OU reseller pai (user_is_reseller_parent_of). Fase 66-01 bug 11.';
