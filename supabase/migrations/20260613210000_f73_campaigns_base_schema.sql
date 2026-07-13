-- Fase 73-002: schema base de Campanhas/Impulsos onda 4 (aditivo, backward-compat)
-- Timestamps originais 20260613200000-200002 ja ocupados (contacts onda3 foundation).
-- Renumerado para 20260613210000-210002.

-- 1. Lista de supressao / opt-out (LGPD + anti-ban)
CREATE TABLE IF NOT EXISTS suppression_list_crmecoup (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  phone TEXT,
  contact_id UUID REFERENCES contacts_crmecoup(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT 'manual',
  source TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- UNIQUE parcial: so quando phone nao e null (permite supressao por contact_id sem phone)
CREATE UNIQUE INDEX IF NOT EXISTS uq_suppression_org_phone
  ON suppression_list_crmecoup(org_id, phone) WHERE phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_suppression_org_phone
  ON suppression_list_crmecoup(org_id, phone);

ALTER TABLE suppression_list_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS: user_has_org_access_crmecoup(auth.uid(), org_id) — padrao do projeto
-- (user_has_org_access unaria NAO existe; usar a forma binaria com auth.uid())
CREATE POLICY suppression_select ON suppression_list_crmecoup
  FOR SELECT USING (user_has_org_access_crmecoup(auth.uid(), org_id));
CREATE POLICY suppression_insert ON suppression_list_crmecoup
  FOR INSERT WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
CREATE POLICY suppression_delete ON suppression_list_crmecoup
  FOR DELETE USING (user_has_org_access_crmecoup(auth.uid(), org_id));

-- 2. Janela de envio (quiet hours) por campanha. NULL = sem restricao (comportamento atual).
ALTER TABLE campaigns_crmecoup
  ADD COLUMN IF NOT EXISTS send_window_json JSONB;
COMMENT ON COLUMN campaigns_crmecoup.send_window_json IS
  'Janela de envio {"hour_start":"09:00","hour_end":"20:00","days_of_week":[1,2,3,4,5],"timezone":"America/Sao_Paulo"}. NULL=sem janela.';

-- 3. RPC de checagem de supressao (usada pelo motor via service_role)
-- SECURITY DEFINER para acessar tabela sem passar pela RLS de sessao
-- Lockdown: revogado de PUBLIC/anon/authenticated; apenas service_role
CREATE OR REPLACE FUNCTION is_phone_suppressed(p_org_id UUID, p_phone TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM suppression_list_crmecoup
    WHERE org_id = p_org_id AND phone IS NOT NULL AND phone = p_phone
  );
$$;

-- Lockdown de seguranca critico (licao da onda 3):
-- DEFAULT do Postgres da EXECUTE para PUBLIC/anon. Revogar explicitamente.
-- Guard via service_role JWT (nao auth.uid() IS NULL, que e true tambem para anon).
REVOKE ALL ON FUNCTION is_phone_suppressed(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION is_phone_suppressed(UUID, TEXT) TO service_role;
