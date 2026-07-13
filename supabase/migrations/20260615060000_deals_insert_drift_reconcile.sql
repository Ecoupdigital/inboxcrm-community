-- SECURITY + DRIFT: reconcilia o INSERT de deals_crmecoup com o intent commitado.
--
-- BUG (achado IMP-2/IMP-3 do up-revisor): deals_crmecoup tem 2 policies PERMISSIVE de INSERT
-- (OR'd): `Users can insert org deals` (user_has_org_access = QUALQUER membro, incl. futuro
-- viewer/member) E `deals_insert` (owner/admin/agent). A permissiva ANULA o role-gate — mesma
-- classe do #243 (channels).
--
-- DRIFT comprovado: a migration 20260430000001_cleanup_redundant_policies JA dropa
-- `Users can insert org deals` E esta registrada no ledger do PROD, MAS a policy continua VIVA
-- (recriada fora de migration / drop nao pegou). Logo a migration sozinha nao resolve — este
-- arquivo re-dropa de fato e consolida.
--
-- Hoje o PROD so tem roles owner/admin/agent/reseller_admin (0 viewer/member), entao nao ha
-- exploracao ativa. POREM existe 1 usuario reseller_admin real, e reseller_admin NAO esta em
-- `deals_insert` — a permissiva e o unico caminho de INSERT dele. Dropar so a permissiva
-- quebraria esse usuario. Fix seguro: consolida o INSERT num role-gate que INCLUI reseller_admin
-- (preserva todos os usuarios reais) e bloqueia viewer/member (inexistentes hoje, futuro-proof).
-- Puramente RESTRITIVO p/ viewer/member; ZERO mudanca p/ owner/admin/agent/reseller_admin.

DROP POLICY IF EXISTS "Users can insert org deals" ON public.deals_crmecoup;
DROP POLICY IF EXISTS deals_insert ON public.deals_crmecoup;

CREATE POLICY deals_insert ON public.deals_crmecoup
  FOR INSERT
  WITH CHECK (
    user_has_org_role_crmecoup(org_id, ARRAY['owner','admin','agent','reseller_admin'])
    OR is_super_admin_crmecoup(auth.uid())
  );

COMMENT ON POLICY deals_insert ON public.deals_crmecoup IS
  'SEC/drift: INSERT de deal por owner/admin/agent/reseller_admin (+super). Consolidou a policy permissiva legada Users-can-insert-org-deals (any-member) que o 20260430000001 ja tentava dropar.';
