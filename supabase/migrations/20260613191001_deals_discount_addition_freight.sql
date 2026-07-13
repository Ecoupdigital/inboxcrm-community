-- Fase 71 Gap 3 (continuação): discount/addition/freight em deals_crmecoup
-- São ajustes globais do deal (não por produto individual).
-- total = subtotal_produtos - discount + addition + freight

ALTER TABLE deals_crmecoup
  ADD COLUMN IF NOT EXISTS discount  NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS addition  NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS freight   NUMERIC DEFAULT 0;
