-- Fase 90.4: picker de templates Gupshup vazio para super admin.
--
-- A policy de SELECT de gupshup_templates_crmecoup exigia membership direto na
-- org. Super admin (que opera orgs sem ter membership, ex: Jonathan na 442) via
-- o dialog "enviar template gupshup" sempre vazio, mesmo com templates APPROVED
-- no banco. Todas as demais tabelas do fluxo (conversations, messages, canais)
-- usam user_has_org_access_crmecoup(auth.uid(), org_id) = membership OU super
-- admin; whatsapp_cloud_templates_crmecoup tem policy super_admin_full_access.
-- Esta era a única exceção.

DROP POLICY IF EXISTS gupshup_templates_select_members ON public.gupshup_templates_crmecoup;

CREATE POLICY gupshup_templates_select_org_access
  ON public.gupshup_templates_crmecoup
  FOR SELECT TO authenticated
  USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
