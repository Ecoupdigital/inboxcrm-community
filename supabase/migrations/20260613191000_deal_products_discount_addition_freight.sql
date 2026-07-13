-- Fase 71 Gap 3: adicionar discount/addition/freight em deal_products_crmecoup
-- Colunas aditivas (nullable, default 0) para persistir ajustes do total.
-- A lógica de total = subtotal - discount + addition + freight fica no app.

ALTER TABLE deal_products_crmecoup
  ADD COLUMN IF NOT EXISTS discount  NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS addition  NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS freight   NUMERIC DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deal_products_discount_nneg') THEN
    ALTER TABLE deal_products_crmecoup ADD CONSTRAINT deal_products_discount_nneg CHECK (discount >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deal_products_addition_nneg') THEN
    ALTER TABLE deal_products_crmecoup ADD CONSTRAINT deal_products_addition_nneg CHECK (addition >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='deal_products_freight_nneg') THEN
    ALTER TABLE deal_products_crmecoup ADD CONSTRAINT deal_products_freight_nneg CHECK (freight >= 0);
  END IF;
END $$;
