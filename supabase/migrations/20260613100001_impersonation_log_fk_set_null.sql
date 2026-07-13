-- Fase 68-02: auditoria de impersonação deve sobreviver ao delete de orgs
-- A FK impersonated_org_id -> organizations_crmecoup estava ON DELETE CASCADE,
-- apagando registros de auditoria quando uma org-alvo era removida.
-- Solução: mudar para ON DELETE SET NULL (coluna deve aceitar NULL).

ALTER TABLE reseller_impersonation_log_crmecoup
  DROP CONSTRAINT IF EXISTS reseller_impersonation_log_crmecoup_impersonated_org_id_fkey;

ALTER TABLE reseller_impersonation_log_crmecoup
  ALTER COLUMN impersonated_org_id DROP NOT NULL;

ALTER TABLE reseller_impersonation_log_crmecoup
  ADD CONSTRAINT reseller_impersonation_log_crmecoup_impersonated_org_id_fkey
  FOREIGN KEY (impersonated_org_id)
  REFERENCES organizations_crmecoup(id)
  ON DELETE SET NULL;
