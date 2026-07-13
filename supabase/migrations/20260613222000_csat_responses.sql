-- Fase 76-04: CSAT/NPS pós-atendimento. Tabela de respostas + RLS por org.
-- Aditiva. O envio da pesquisa ao contato (mensagem real) fica atrás de flag (follow-up).

CREATE TABLE IF NOT EXISTS csat_responses_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  conversation_id UUID,
  contact_id UUID,
  survey_type TEXT NOT NULL DEFAULT 'csat' CHECK (survey_type IN ('csat', 'nps')),
  score INTEGER NOT NULL,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_csat_org_created ON csat_responses_crmecoup(org_id, created_at DESC);

ALTER TABLE csat_responses_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS pela convenção do projeto (sem GUC): acesso por org via helper.
DROP POLICY IF EXISTS csat_org_select ON csat_responses_crmecoup;
CREATE POLICY csat_org_select ON csat_responses_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));
DROP POLICY IF EXISTS csat_org_insert ON csat_responses_crmecoup;
CREATE POLICY csat_org_insert ON csat_responses_crmecoup
  FOR INSERT WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
DROP POLICY IF EXISTS csat_org_delete ON csat_responses_crmecoup;
CREATE POLICY csat_org_delete ON csat_responses_crmecoup
  FOR DELETE USING (user_has_org_access_crmecoup(auth.uid(), org_id));

COMMENT ON TABLE csat_responses_crmecoup IS 'Fase 76-04: respostas de CSAT/NPS pós-atendimento.';
