-- Fase 93 Plano 01: schema do motor RFM B2B (tabela propria + config).
-- MODULO B2B/PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Deploy SO na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + INSERT em
-- schema_migrations, owner-gated (ver 93-06 runbook). Tudo aditivo, flag OFF.

-- BLOCO 1: config do RFM por org. sample_min = corte de valor que EXCLUI o
-- pedido do calculo de F/M (decisao do dono: 17 pedidos <= R$6, 0 cliente
-- so-amostra; parametrizavel, sem segmento prescritor). window_months = janela
-- rolante do R/F/M.
CREATE TABLE IF NOT EXISTS public.rfm_config_crmecoup (
  org_id UUID PRIMARY KEY REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  sample_min NUMERIC(12,2) NOT NULL DEFAULT 6.00 CHECK (sample_min >= 0),
  window_months SMALLINT NOT NULL DEFAULT 12 CHECK (window_months BETWEEN 1 AND 60),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.rfm_config_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rfm_config_access ON public.rfm_config_crmecoup;
CREATE POLICY rfm_config_access ON public.rfm_config_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
DROP TRIGGER IF EXISTS update_rfm_config_updated_at ON public.rfm_config_crmecoup;
CREATE TRIGGER update_rfm_config_updated_at
  BEFORE UPDATE ON public.rfm_config_crmecoup
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE public.rfm_config_crmecoup IS
  'Config do motor RFM por org: corte de amostra (sample_min) e janela rolante (window_months). Fase 93.';
COMMENT ON COLUMN public.rfm_config_crmecoup.sample_min IS
  'Pedidos com total <= sample_min sao excluidos do calculo de F/M (amostra marginal). Default R$6,00. Fase 93.';

-- BLOCO 2: resultado RFM por contato (1:1). Tabela PROPRIA de proposito:
-- recompute diario NAO deve tocar contacts_crmecoup (updated_at/quota/realtime).
CREATE TABLE IF NOT EXISTS public.contact_rfm_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL UNIQUE REFERENCES public.contacts_crmecoup(id) ON DELETE CASCADE,
  window_months SMALLINT NOT NULL DEFAULT 12,
  recency_days INTEGER,
  frequency INTEGER NOT NULL DEFAULT 0,
  monetary NUMERIC(14,2) NOT NULL DEFAULT 0,
  r_score SMALLINT CHECK (r_score BETWEEN 1 AND 5),
  f_score SMALLINT CHECK (f_score BETWEEN 1 AND 5),
  m_score SMALLINT CHECK (m_score BETWEEN 1 AND 5),
  segment TEXT CHECK (segment IN ('campeao','leal','potencial','novo','em_risco','hibernando','perdido')),
  -- honestidade na UI com base pequena: qual metodo produziu os scores.
  score_method TEXT NOT NULL DEFAULT 'absolute' CHECK (score_method IN ('quintile','absolute')),
  orders_count INTEGER NOT NULL DEFAULT 0,
  first_order_at DATE,
  last_order_at DATE,
  avg_cycle_days NUMERIC(10,2),
  at_risk BOOLEAN NOT NULL DEFAULT false,
  risk_reason TEXT CHECK (risk_reason IS NULL OR risk_reason IN ('cycle_exceeded','recency_fallback')),
  alerted_at TIMESTAMPTZ,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contact_rfm_org ON public.contact_rfm_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_contact_rfm_org_segment ON public.contact_rfm_crmecoup(org_id, segment);
CREATE INDEX IF NOT EXISTS idx_contact_rfm_org_atrisk
  ON public.contact_rfm_crmecoup(org_id, at_risk) WHERE at_risk = true;
ALTER TABLE public.contact_rfm_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS contact_rfm_access ON public.contact_rfm_crmecoup;
CREATE POLICY contact_rfm_access ON public.contact_rfm_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
DROP TRIGGER IF EXISTS update_contact_rfm_updated_at ON public.contact_rfm_crmecoup;
CREATE TRIGGER update_contact_rfm_updated_at
  BEFORE UPDATE ON public.contact_rfm_crmecoup
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE public.contact_rfm_crmecoup IS
  'Resultado RFM por contato (1:1). Tabela propria para o recompute diario nao tocar contacts_crmecoup. Fase 93.';
COMMENT ON COLUMN public.contact_rfm_crmecoup.score_method IS
  'quintile (base com massa/dispersao) ou absolute (faixas fixas com base pequena). Honestidade na UI. Fase 93.';
COMMENT ON COLUMN public.contact_rfm_crmecoup.at_risk IS
  'Saude individual ORTOGONAL ao segment: recency_days > 1,5 x avg_cycle_days (ciclo) ou r_score baixo (fallback). Fase 93.';

-- BLOCO 3: post-check fail-fast (modelo 20260706100000).
DO $$
DECLARE v_cfg boolean; v_rfm boolean; v_rls int; v_idx int;
BEGIN
  SELECT to_regclass('public.rfm_config_crmecoup') IS NOT NULL INTO v_cfg;
  IF NOT v_cfg THEN RAISE EXCEPTION 'rfm_config_crmecoup nao criada'; END IF;
  SELECT to_regclass('public.contact_rfm_crmecoup') IS NOT NULL INTO v_rfm;
  IF NOT v_rfm THEN RAISE EXCEPTION 'contact_rfm_crmecoup nao criada'; END IF;
  SELECT count(*) INTO v_rls FROM pg_tables
   WHERE tablename IN ('rfm_config_crmecoup','contact_rfm_crmecoup')
     AND schemaname='public' AND rowsecurity = true;
  IF v_rls <> 2 THEN RAISE EXCEPTION 'RLS nao habilitada nas 2 tabelas (% de 2)', v_rls; END IF;
  SELECT count(*) INTO v_idx FROM pg_indexes
   WHERE tablename='contact_rfm_crmecoup'
     AND indexname IN ('idx_contact_rfm_org_segment','idx_contact_rfm_org_atrisk');
  IF v_idx <> 2 THEN RAISE EXCEPTION 'indices (org,segment)/(org,at_risk) faltando (% de 2)', v_idx; END IF;
  RAISE NOTICE 'Migration 93-01 OK: rfm_config + contact_rfm com RLS e indices';
END $$;
