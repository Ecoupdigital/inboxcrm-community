-- SECURITY (CRÍTICO): impede owner/admin comum de auto-escalar colunas privilegiadas da org.
--
-- BUG (priv-esc + billing bypass + sandbox escape): a policy `organizations_admin_update` deixa
-- owner/admin da org dar UPDATE na própria org row. RLS é ROW-level, não COLUMN-level → um
-- owner/admin comum, via PostgREST direto, seta QUALQUER coluna, inclusive:
--   • billing_status = 'active'  → acesso grátis permanente (bypass de pagamento). Perda de receita.
--   • javascript_node_enabled = true → liga o node JS (cujo "sandbox" é new Function() no realm do
--     Edge Function, NÃO sandbox real — escape conhecido/documentado) → atacante lê Deno.env
--     (SERVICE_ROLE_KEY = acesso ao banco de TODAS as orgs, ENCRYPTION_KEY, ASAAS_API_KEY).
--     Compromisso multi-tenant total.
--   • plan_id / org_type / parent_org_id → upgrade de plano grátis + manipulação de hierarquia.
-- A intenção documentada (automation-executor L3004) é "liberação manual via super-admin", mas a
-- RLS nunca enforçou isso a nível de coluna. Comprovado ao vivo: owner self-escalou js_node +
-- billing_status.
--
-- FIX: trigger BEFORE UPDATE que bloqueia mudança das colunas privilegiadas por quem não é
-- super_admin. Espelha o padrão de trg_enforce_membership_field_permissions. Contextos de sistema
-- (service_role, migração) têm auth.uid() NULL → liberados (asaas-webhook seta billing_status via
-- service role; reseller mgmt via edge functions service role; super_admin via UI admin).
-- Colunas NÃO privilegiadas (name, branding, etc.) seguem editáveis por owner/admin.

CREATE OR REPLACE FUNCTION public.enforce_org_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Sistema (service_role/migração: auth.uid() NULL) e super_admin: liberados.
  IF auth.uid() IS NULL OR is_super_admin_crmecoup(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Usuário comum (owner/admin da org): NÃO pode tocar colunas privilegiadas.
  IF NEW.javascript_node_enabled IS DISTINCT FROM OLD.javascript_node_enabled
     OR NEW.billing_status IS DISTINCT FROM OLD.billing_status
     OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.org_type IS DISTINCT FROM OLD.org_type
     OR NEW.parent_org_id IS DISTINCT FROM OLD.parent_org_id
  THEN
    RAISE EXCEPTION 'forbidden: only super_admin can change privileged org columns (javascript_node_enabled, billing_status, plan_id, org_type, parent_org_id)'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_org_privileged_columns ON public.organizations_crmecoup;
CREATE TRIGGER trg_enforce_org_privileged_columns
  BEFORE UPDATE ON public.organizations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_org_privileged_columns();

COMMENT ON FUNCTION public.enforce_org_privileged_columns() IS
  'SEC: bloqueia owner/admin comum de auto-escalar billing_status/javascript_node_enabled/plan_id/org_type/parent_org_id. Só super_admin ou service_role (auth.uid NULL). Ver 20260615040000.';
