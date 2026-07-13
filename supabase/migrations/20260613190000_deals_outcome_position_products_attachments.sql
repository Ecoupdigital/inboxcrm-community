-- ============================================================================
-- Fase 71 Plano 01 — Onda 2 MELHORIAS (CRM/Deals). ADITIVA, backward-compat.
-- Timestamp: 20260613190000 (20260613180000 estava ocupado por webhook_events_log).
-- Colunas de desfecho + ordenacao em deals; tabelas deal_products / deal_attachments;
-- bucket privado deal-attachments; fix RLS GUC em products/loss_reasons (classe GES-01).
-- ============================================================================

-- BLOCO 1: desfecho (Won/Lost) + ordenacao manual em deals_crmecoup
ALTER TABLE public.deals_crmecoup
  ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT 'open'
    CHECK (outcome IN ('open', 'won', 'lost')),
  ADD COLUMN IF NOT EXISTS loss_reason_id UUID
    REFERENCES public.loss_reasons_crmecoup(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS position INTEGER;

COMMENT ON COLUMN public.deals_crmecoup.outcome IS
  'Desfecho do deal: open (em aberto, default), won (ganho), lost (perdido). Fase 71.';
COMMENT ON COLUMN public.deals_crmecoup.loss_reason_id IS
  'FK opcional para loss_reasons_crmecoup quando outcome=lost. Fase 71.';
COMMENT ON COLUMN public.deals_crmecoup.closed_at IS
  'Data/hora em que o deal foi marcado como won ou lost. NULL = ainda em aberto. Fase 71.';
COMMENT ON COLUMN public.deals_crmecoup.position IS
  'Ordem manual do card dentro da coluna (stage). NULL = usa created_at desc (legado). Fase 71.';

-- Indice parcial para consultas de conversao por estagio
CREATE INDEX IF NOT EXISTS idx_deals_outcome ON public.deals_crmecoup(org_id, outcome);
-- Indice para ordenacao manual por stage
CREATE INDEX IF NOT EXISTS idx_deals_stage_position ON public.deals_crmecoup(stage_id, position);

-- BLOCO 2: linhas de produto por deal (persistencia do DealProductsSection)
CREATE TABLE IF NOT EXISTS public.deal_products_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  deal_id UUID NOT NULL REFERENCES public.deals_crmecoup(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products_crmecoup(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deal_products_deal ON public.deal_products_crmecoup(deal_id);
CREATE INDEX IF NOT EXISTS idx_deal_products_org ON public.deal_products_crmecoup(org_id);

ALTER TABLE public.deal_products_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deal_products_access ON public.deal_products_crmecoup;
CREATE POLICY deal_products_access ON public.deal_products_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

COMMENT ON TABLE public.deal_products_crmecoup IS
  'Linhas de produto de um deal. name/quantity/unit_price espelham o DealProductsSection. product_id opcional (catalogo). Fase 71.';

-- Realtime para detalhe do deal (mantém consistencia ao reabrir)
ALTER TABLE public.deal_products_crmecoup REPLICA IDENTITY FULL;

-- BLOCO 3: metadata de anexos do deal
CREATE TABLE IF NOT EXISTS public.deal_attachments_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  deal_id UUID NOT NULL REFERENCES public.deals_crmecoup(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size_bytes BIGINT,
  mime_type TEXT,
  uploaded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deal_attachments_deal ON public.deal_attachments_crmecoup(deal_id);
CREATE INDEX IF NOT EXISTS idx_deal_attachments_org ON public.deal_attachments_crmecoup(org_id);

ALTER TABLE public.deal_attachments_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deal_attachments_access ON public.deal_attachments_crmecoup;
CREATE POLICY deal_attachments_access ON public.deal_attachments_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

COMMENT ON TABLE public.deal_attachments_crmecoup IS
  'Metadata de anexos do deal. Binario no bucket privado deal-attachments, path <org_id>/<deal_id>/<ts>_<nome>. Fase 71.';

-- Bucket PRIVADO (licao IA-26 fase 68: publico = vazamento). Limite 25MB/arquivo.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('deal-attachments', 'deal-attachments', false, 26214400)
ON CONFLICT (id) DO NOTHING;

-- RLS storage.objects: org isolation pelo 1o segmento do path (modelo KB)
DROP POLICY IF EXISTS "deal_att_upload_org" ON storage.objects;
CREATE POLICY "deal_att_upload_org" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'deal-attachments' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM public.memberships_crmecoup WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "deal_att_read_org" ON storage.objects;
CREATE POLICY "deal_att_read_org" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'deal-attachments' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM public.memberships_crmecoup WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "deal_att_delete_org" ON storage.objects;
CREATE POLICY "deal_att_delete_org" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'deal-attachments' AND
    (storage.foldername(name))[1] IN (
      SELECT org_id::text FROM public.memberships_crmecoup WHERE user_id = auth.uid()
    )
  );

-- BLOCO 4: fix RLS GUC (classe GES-01) em products_crmecoup e loss_reasons_crmecoup
-- Antes: org_id = current_setting('app.current_org_id') -> GUC nunca setada -> 0 rows.
-- Depois: user_has_org_access_crmecoup(auth.uid(), org_id) -> consistente com resto do sistema.
-- Nomes exatos das policies originais (confirmado em 20260410000001_settings_tables.sql:40-47,62-70).
DROP POLICY IF EXISTS "products_select" ON public.products_crmecoup;
DROP POLICY IF EXISTS "products_insert" ON public.products_crmecoup;
DROP POLICY IF EXISTS "products_update" ON public.products_crmecoup;
DROP POLICY IF EXISTS "products_delete" ON public.products_crmecoup;
DROP POLICY IF EXISTS "products_access"  ON public.products_crmecoup;

CREATE POLICY products_access ON public.products_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP POLICY IF EXISTS "loss_reasons_select" ON public.loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_insert" ON public.loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_update" ON public.loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_delete" ON public.loss_reasons_crmecoup;
DROP POLICY IF EXISTS "loss_reasons_access" ON public.loss_reasons_crmecoup;

CREATE POLICY loss_reasons_access ON public.loss_reasons_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

-- BLOCO 5: post-check fail-fast (modelo 20260417130000)
DO $$
DECLARE v_cols int; v_buckets boolean; v_dp boolean; v_da boolean; v_guc int;
BEGIN
  SELECT count(*) INTO v_cols FROM information_schema.columns
   WHERE table_name='deals_crmecoup' AND column_name IN ('outcome','loss_reason_id','closed_at','position');
  IF v_cols <> 4 THEN RAISE EXCEPTION 'deals_crmecoup faltam colunas (% de 4)', v_cols; END IF;

  SELECT to_regclass('public.deal_products_crmecoup') IS NOT NULL INTO v_dp;
  IF NOT v_dp THEN RAISE EXCEPTION 'deal_products_crmecoup nao criada'; END IF;

  SELECT to_regclass('public.deal_attachments_crmecoup') IS NOT NULL INTO v_da;
  IF NOT v_da THEN RAISE EXCEPTION 'deal_attachments_crmecoup nao criada'; END IF;

  SELECT EXISTS(SELECT 1 FROM storage.buckets WHERE id='deal-attachments' AND public=false) INTO v_buckets;
  IF NOT v_buckets THEN RAISE EXCEPTION 'bucket deal-attachments ausente ou publico'; END IF;

  SELECT count(*) INTO v_guc FROM pg_policies
   WHERE tablename IN ('products_crmecoup','loss_reasons_crmecoup') AND qual LIKE '%current_setting%';
  IF v_guc > 0 THEN RAISE EXCEPTION 'RLS GUC ainda presente (% policies)', v_guc; END IF;

  RAISE NOTICE 'Migration 71-01 OK: % cols deals, deal_products/attachments criadas, bucket privado, RLS GUC corrigida', v_cols;
END $$;
