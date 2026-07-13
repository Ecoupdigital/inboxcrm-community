-- CONTATOS-15: decrementar contador de quota ao deletar contato
-- Fase 68-04
--
-- Schema de usage_counters_crmecoup (ver 20260417210001):
--   PRIMARY KEY (org_id, period char(7), metric)
--   period = YYYY-MM (ex: '2026-06')
-- check_org_quota usa to_char(now(), 'YYYY-MM') para o período corrente.

CREATE OR REPLACE FUNCTION fn_contacts_quota_decrement() RETURNS trigger AS $$
BEGIN
  UPDATE usage_counters_crmecoup
  SET value = GREATEST(0, value - 1),
      last_updated = now()
  WHERE org_id = OLD.org_id
    AND metric = 'contacts'
    AND period = to_char(now(), 'YYYY-MM');
  RETURN OLD;
END $$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_contacts_quota_decrement ON contacts_crmecoup;
CREATE TRIGGER trg_contacts_quota_decrement
  AFTER DELETE ON contacts_crmecoup
  FOR EACH ROW EXECUTE FUNCTION fn_contacts_quota_decrement();

COMMENT ON FUNCTION fn_contacts_quota_decrement IS
  'Fase 68-04: decrementa usage_counters contacts ao deletar. Evita double-count em delete+reimport.';
