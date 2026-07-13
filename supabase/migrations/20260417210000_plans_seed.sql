-- ============================================================================
-- Migration: Seed plans_ecoup — Fase 22 (Plano 22-02)
-- ============================================================================
-- 3 tiers: starter (R$197/3 clientes + R$29,90 overage / 2k contatos / 2 canais / 2GB)
--          pro     (R$497/15 clientes + R$19,90 overage / 10k contatos / 5 canais / 20GB)
--          unlimited (R$1497/ilimitado / limits=null)
-- Idempotente via ON CONFLICT (slug) DO UPDATE.
-- Ref: WL-22-03 / RESEARCH 1.2
-- ============================================================================

BEGIN;

INSERT INTO public.plans_ecoup (slug, name, audience, base_price_cents, client_allowance, overage_per_client_cents, limits_jsonb, features_jsonb, is_active) VALUES
  (
    'starter',
    'Starter',
    'reseller',
    19700,  -- R$197,00
    3,
    2990,   -- R$29,90 / cliente extra
    jsonb_build_object(
      'contacts', 2000,
      'channels', 2,
      'storage_bytes', 2147483648  -- 2 GB
    ),
    jsonb_build_object(
      'white_label_billing', true,
      'custom_domain', false,
      'mcp_enabled', false,
      'unlimited_ai', true,
      'unlimited_whatsapp', true
    ),
    true
  ),
  (
    'pro',
    'Pro',
    'reseller',
    49700,  -- R$497,00
    15,
    1990,   -- R$19,90 / cliente extra
    jsonb_build_object(
      'contacts', 10000,
      'channels', 5,
      'storage_bytes', 21474836480  -- 20 GB
    ),
    jsonb_build_object(
      'white_label_billing', true,
      'custom_domain', true,
      'mcp_enabled', true,
      'unlimited_ai', true,
      'unlimited_whatsapp', true
    ),
    true
  ),
  (
    'unlimited',
    'Unlimited',
    'reseller',
    149700,  -- R$1.497,00
    NULL,   -- ilimitado
    NULL,   -- sem overage
    jsonb_build_object(
      'contacts', NULL,
      'channels', NULL,
      'storage_bytes', 107374182400  -- 100 GB (hard cap, nao ilimitado realmente)
    ),
    jsonb_build_object(
      'white_label_billing', true,
      'custom_domain', true,
      'mcp_enabled', true,
      'priority_support', true,
      'unlimited_ai', true,
      'unlimited_whatsapp', true
    ),
    true
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  base_price_cents = EXCLUDED.base_price_cents,
  client_allowance = EXCLUDED.client_allowance,
  overage_per_client_cents = EXCLUDED.overage_per_client_cents,
  limits_jsonb = EXCLUDED.limits_jsonb,
  features_jsonb = EXCLUDED.features_jsonb,
  is_active = EXCLUDED.is_active,
  updated_at = now();

-- Post-check
DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM plans_ecoup WHERE is_active = true AND slug IN ('starter','pro','unlimited');
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Post-check 22-02-m1: esperava 3 plans ativos, encontrou %', v_count;
  END IF;
  RAISE NOTICE 'Post-check 22-02 migration 1 (plans seed): OK (3 tiers ativos)';
END $$;

COMMIT;
