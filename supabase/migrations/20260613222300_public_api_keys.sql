-- Fase 76-08: API pública REST. Tabela de API keys (hash sha256, nunca plaintext) +
-- webhooks de saída por org. RLS por org. Função de validação (resolve org pela key).

CREATE TABLE IF NOT EXISTS api_keys_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,                    -- primeiros 8 chars (exibição)
  key_hash TEXT NOT NULL UNIQUE,               -- sha256 hex da key completa
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read'],
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys_crmecoup(key_hash) WHERE is_active;

CREATE TABLE IF NOT EXISTS org_webhooks_crmecoup (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  event TEXT NOT NULL,                          -- ex: 'contact.created', 'deal.updated'
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE api_keys_crmecoup ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_webhooks_crmecoup ENABLE ROW LEVEL SECURITY;

-- RLS por org (sem GUC). key_hash nunca é exposto ao frontend (select omite no app).
DROP POLICY IF EXISTS api_keys_org ON api_keys_crmecoup;
CREATE POLICY api_keys_org ON api_keys_crmecoup
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));
DROP POLICY IF EXISTS webhooks_org ON org_webhooks_crmecoup;
CREATE POLICY webhooks_org ON org_webhooks_crmecoup
  USING (user_has_org_access_crmecoup(auth.uid(), org_id))
  WITH CHECK (user_has_org_access_crmecoup(auth.uid(), org_id));

-- Validação da key (chamada pela edge function public-api via service role).
-- LOCKDOWN: SECURITY DEFINER + service_role por claim JWT + REVOKE anon. Retorna org_id
-- + scopes da key ativa cujo hash bate. Atualiza last_used_at.
CREATE OR REPLACE FUNCTION resolve_api_key(p_key_hash TEXT)
RETURNS TABLE(org_id UUID, scopes TEXT[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (current_setting('request.jwt.claims', true)::json ->> 'role') <> 'service_role' THEN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  END IF;
  UPDATE api_keys_crmecoup SET last_used_at = now() WHERE key_hash = p_key_hash AND is_active;
  RETURN QUERY SELECT k.org_id, k.scopes FROM api_keys_crmecoup k WHERE k.key_hash = p_key_hash AND k.is_active;
END; $$;

REVOKE EXECUTE ON FUNCTION resolve_api_key(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION resolve_api_key(TEXT) TO service_role;

COMMENT ON TABLE api_keys_crmecoup IS 'Fase 76-08: API keys da API pública (hash sha256, nunca plaintext).';
