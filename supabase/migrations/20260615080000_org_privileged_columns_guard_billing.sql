-- SECURITY (completa #250): estende enforce_org_privileged_columns com colunas de billing/Asaas.
--
-- O up-revisor (revisão adversarial de #250-256) achou que a lista de colunas privilegiadas do
-- trigger #250 estava INCOMPLETA. Além das 5 já protegidas (javascript_node_enabled/billing_status/
-- plan_id/org_type/parent_org_id), um owner/admin comum podia, via PostgREST direto (a policy
-- organizations_admin_update é row-level, não column-level), setar:
--   • cancel_at_period_end → desfaz um cancelamento agendado (cron cancela após inadimplência) =
--     persistência de serviço sem pagar.
--   • asaas_subaccount_id / asaas_subaccount_api_key_encrypted / asaas_customer_id /
--     asaas_subscription_id / asaas_wallet_id → identidade/credencial de billing (setadas pela
--     integração Asaas via service role). Owner sobrescrever/nullificar corrompe o vínculo.
--   • account_status_jsonb → status KYC (setado pelo Asaas). Owner forja o display admin.
-- NÃO incluído de propósito: feature_flags (é owner/admin self-service por design —
-- FeatureFlagsSettings.tsx; javascript_node_enabled, o flag super-admin-only, é coluna SEPARADA já
-- protegida). auto_assign_* e openai_api_key são config própria da org (não privilégio).
--
-- Fix: recria o trigger function adicionando as 7 colunas. Sistema (service_role/Asaas: auth.uid()
-- NULL) e super_admin seguem liberados. ZERO mudança p/ os fluxos legítimos (asaas-* edge functions
-- usam service role).

CREATE OR REPLACE FUNCTION public.enforce_org_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Sistema (service_role/migração/Asaas: auth.uid() NULL) e super_admin: liberados.
  IF auth.uid() IS NULL OR is_super_admin_crmecoup(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.javascript_node_enabled IS DISTINCT FROM OLD.javascript_node_enabled
     OR NEW.billing_status IS DISTINCT FROM OLD.billing_status
     OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.org_type IS DISTINCT FROM OLD.org_type
     OR NEW.parent_org_id IS DISTINCT FROM OLD.parent_org_id
     OR NEW.cancel_at_period_end IS DISTINCT FROM OLD.cancel_at_period_end
     OR NEW.asaas_subaccount_id IS DISTINCT FROM OLD.asaas_subaccount_id
     OR NEW.asaas_subaccount_api_key_encrypted IS DISTINCT FROM OLD.asaas_subaccount_api_key_encrypted
     OR NEW.asaas_customer_id IS DISTINCT FROM OLD.asaas_customer_id
     OR NEW.asaas_subscription_id IS DISTINCT FROM OLD.asaas_subscription_id
     OR NEW.asaas_wallet_id IS DISTINCT FROM OLD.asaas_wallet_id
     OR NEW.account_status_jsonb IS DISTINCT FROM OLD.account_status_jsonb
  THEN
    RAISE EXCEPTION 'forbidden: only super_admin can change privileged org columns (plan/billing/hierarchy/asaas/kyc/js_node)'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
