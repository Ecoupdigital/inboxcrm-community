-- Fase 92 Plano 01: modulo de pedidos B2B + integracao Omie (tudo aditivo, flags OFF por default)
-- Timestamp 20260706100000 (ultima migration existente antes desta: 20260703170000).

-- BLOCO 1: de-para de produtos (codigo do produto no Omie, campo codigo_produto numerico da API)
ALTER TABLE public.products_crmecoup ADD COLUMN IF NOT EXISTS omie_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_org_omie_code
  ON public.products_crmecoup(org_id, omie_code) WHERE omie_code IS NOT NULL;

COMMENT ON COLUMN public.products_crmecoup.omie_code IS
  'Codigo do produto no Omie (de-para pro IncluirPedido/ListarProdutos). Fase 92.';

-- BLOCO 2: de-para de clientes. CNPJ normalizado (14 digitos, sem pontuacao).
-- NAO unique: mesma empresa pode ter 2+ contatos compradores (realidade B2B da Pincbar).
ALTER TABLE public.contacts_crmecoup ADD COLUMN IF NOT EXISTS cnpj TEXT;
ALTER TABLE public.contacts_crmecoup ADD COLUMN IF NOT EXISTS omie_customer_code BIGINT;
CREATE INDEX IF NOT EXISTS idx_contacts_org_cnpj
  ON public.contacts_crmecoup(org_id, cnpj) WHERE cnpj IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_org_omie_customer
  ON public.contacts_crmecoup(org_id, omie_customer_code) WHERE omie_customer_code IS NOT NULL;

COMMENT ON COLUMN public.contacts_crmecoup.cnpj IS
  'CNPJ normalizado (14 digitos). NAO unique: mesma empresa pode ter 2+ contatos compradores. Fase 92.';
COMMENT ON COLUMN public.contacts_crmecoup.omie_customer_code IS
  'codigo_cliente_omie retornado pelo ConsultarCliente/IncluirCliente (de-para). Fase 92.';

-- BLOCO 3: config da integracao Omie por org (modelo: ai_configurations_crmecoup, Fase 29).
-- app_key/app_secret SEMPRE criptografadas server-side (AES-256-GCM, _shared/crypto.ts).
CREATE TABLE IF NOT EXISTS public.omie_integrations_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL UNIQUE REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  app_key_encrypted TEXT NOT NULL,
  app_secret_encrypted TEXT NOT NULL,
  is_key_encrypted BOOLEAN NOT NULL DEFAULT true,
  -- obrigatorios do IncluirPedido, por org (nunca hardcode):
  codigo_categoria TEXT,
  codigo_conta_corrente BIGINT,
  etapa_inicial TEXT NOT NULL DEFAULT '10',
  consumidor_final TEXT NOT NULL DEFAULT 'N' CHECK (consumidor_final IN ('S','N')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_products_import_at TIMESTAMPTZ,
  last_customers_import_at TIMESTAMPTZ,
  last_orders_import_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.omie_integrations_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS omie_integrations_access ON public.omie_integrations_crmecoup;
CREATE POLICY omie_integrations_access ON public.omie_integrations_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP TRIGGER IF EXISTS update_omie_integrations_updated_at ON public.omie_integrations_crmecoup;
CREATE TRIGGER update_omie_integrations_updated_at
  BEFORE UPDATE ON public.omie_integrations_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE public.omie_integrations_crmecoup IS
  'Config da integracao Omie por org: credenciais criptografadas (AES-256-GCM server-side) + parametros obrigatorios do IncluirPedido. Fase 92.';

-- BLOCO 4: pedidos. Pedido e derivado do deal (deal_products) com snapshot imutavel no envio.
-- status: draft (rascunho), submitted (em envio), synced (no Omie), sync_failed (erro, retryavel),
--         imported (historico vindo do Omie via ListarPedidos; nao nasce de deal)
CREATE TABLE IF NOT EXISTS public.orders_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES public.deals_crmecoup(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts_crmecoup(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','synced','sync_failed','imported')),
  -- lado Omie: codigo_pedido (id interno), numero_pedido (humano), etapa atual
  omie_order_id BIGINT,
  omie_order_number TEXT,
  omie_etapa TEXT,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE, -- data do pedido; base do RFM (fase 93)
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  addition NUMERIC(12,2) NOT NULL DEFAULT 0,
  freight NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  sync_error TEXT,
  sync_attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_org ON public.orders_crmecoup(org_id);
CREATE INDEX IF NOT EXISTS idx_orders_deal ON public.orders_crmecoup(deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_contact ON public.orders_crmecoup(contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_org_status ON public.orders_crmecoup(org_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_retry ON public.orders_crmecoup(next_retry_at)
  WHERE status = 'sync_failed' AND next_retry_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_org_omie_id
  ON public.orders_crmecoup(org_id, omie_order_id) WHERE omie_order_id IS NOT NULL;
ALTER TABLE public.orders_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS orders_access ON public.orders_crmecoup;
CREATE POLICY orders_access ON public.orders_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

DROP TRIGGER IF EXISTS update_orders_updated_at ON public.orders_crmecoup;
CREATE TRIGGER update_orders_updated_at
  BEFORE UPDATE ON public.orders_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

COMMENT ON TABLE public.orders_crmecoup IS
  'Pedido B2B derivado do deal (deal_products), com snapshot imutavel dos itens em order_items_crmecoup no momento do envio ao Omie. Fase 92.';

-- BLOCO 5: itens do pedido (snapshot; deal_products segue editavel no deal)
CREATE TABLE IF NOT EXISTS public.order_items_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations_crmecoup(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders_crmecoup(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products_crmecoup(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  omie_product_code TEXT,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  discount NUMERIC(12,2) NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items_crmecoup(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_org ON public.order_items_crmecoup(org_id);
ALTER TABLE public.order_items_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS order_items_access ON public.order_items_crmecoup;
CREATE POLICY order_items_access ON public.order_items_crmecoup
  FOR ALL TO authenticated
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

COMMENT ON TABLE public.order_items_crmecoup IS
  'Snapshot imutavel dos itens do pedido no momento do envio ao Omie (deal_products segue editavel no deal). Fase 92.';

-- BLOCO 6: post-check fail-fast (modelo 20260613190000)
DO $$
DECLARE
  v_products_col boolean;
  v_contacts_cols int;
  v_omie_integrations boolean;
  v_orders boolean;
  v_order_items boolean;
  v_rls int;
BEGIN
  SELECT EXISTS(
    SELECT 1 FROM information_schema.columns
     WHERE table_name='products_crmecoup' AND column_name='omie_code'
  ) INTO v_products_col;
  IF NOT v_products_col THEN RAISE EXCEPTION 'products_crmecoup.omie_code nao criada'; END IF;

  SELECT count(*) INTO v_contacts_cols FROM information_schema.columns
   WHERE table_name='contacts_crmecoup' AND column_name IN ('cnpj','omie_customer_code');
  IF v_contacts_cols <> 2 THEN RAISE EXCEPTION 'contacts_crmecoup faltam colunas (% de 2)', v_contacts_cols; END IF;

  SELECT to_regclass('public.omie_integrations_crmecoup') IS NOT NULL INTO v_omie_integrations;
  IF NOT v_omie_integrations THEN RAISE EXCEPTION 'omie_integrations_crmecoup nao criada'; END IF;

  SELECT to_regclass('public.orders_crmecoup') IS NOT NULL INTO v_orders;
  IF NOT v_orders THEN RAISE EXCEPTION 'orders_crmecoup nao criada'; END IF;

  SELECT to_regclass('public.order_items_crmecoup') IS NOT NULL INTO v_order_items;
  IF NOT v_order_items THEN RAISE EXCEPTION 'order_items_crmecoup nao criada'; END IF;

  SELECT count(*) INTO v_rls FROM pg_tables
   WHERE tablename IN ('omie_integrations_crmecoup','orders_crmecoup','order_items_crmecoup')
     AND schemaname='public' AND rowsecurity = true;
  IF v_rls <> 3 THEN RAISE EXCEPTION 'RLS nao habilitada nas 3 tabelas novas (% de 3)', v_rls; END IF;

  RAISE NOTICE 'Migration 92-01 OK: omie_code/cnpj/omie_customer_code criados, 3 tabelas novas com RLS habilitado';
END $$;
