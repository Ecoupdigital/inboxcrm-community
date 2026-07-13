-- Fase 107-05: grupos de automações (lista plana -> grupos nomeados na listagem).
-- Aditiva e backward-compat: automações existentes ficam group_name NULL ("Sem grupo").
-- RLS: coberta pelas policies existentes de automations_crmecoup (SELECT member,
-- UPDATE owner/admin) - zero policy nova (research fase 107, lista-grupos.md §2).
-- Limitação registrada: clone_automation NÃO copia group_name (lista fixa de colunas);
-- cópia nasce "Sem grupo" (decisão consciente, não alterar a função nesta fase).
-- APLICAÇÃO: via psql + registro em schema_migrations (runbook O6, ato do dono).
-- NUNCA supabase db push no SaaS (drift histórico).

ALTER TABLE automations_crmecoup
  ADD COLUMN IF NOT EXISTS group_name TEXT; -- NULL = sem grupo

COMMENT ON COLUMN automations_crmecoup.group_name IS
  'Fase 107-05: grupo nomeado da automação na listagem (NULL = sem grupo). Texto livre criado pelo usuário.';

CREATE INDEX IF NOT EXISTS idx_automations_org_group
  ON automations_crmecoup (org_id, group_name);
