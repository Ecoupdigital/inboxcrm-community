-- Fase 73-001: retry com backoff + view unificada de fila (aditivo, backward-compat)
-- Timestamp: 20260613211000 (apos 20260613210002 do PLAN-002)

-- 1. Colunas de retry em boost_leads (tabela propria, pode ter colunas dedicadas)
ALTER TABLE boost_leads_crmecoup
  ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

COMMENT ON COLUMN boost_leads_crmecoup.attempts IS
  'Numero de tentativas de processamento (inclui a primeira). Usado para backoff linear.';
COMMENT ON COLUMN boost_leads_crmecoup.next_retry_at IS
  'Proximo momento em que este lead pode ser re-tentado (now + attempts*2min). NULL = imediato.';

-- Para messages_crmecoup usamos metadata_json (evita churn na tabela compartilhada com inbox).
-- Campos:
--   metadata_json->>'campaign_attempts'    (int-as-string)
--   metadata_json->>'campaign_next_retry_at' (timestamptz-as-string ISO-8601)
-- Nao requer migration de schema — metadata_json JSONB ja existe na tabela.
-- Documentado aqui para referencia:
COMMENT ON COLUMN messages_crmecoup.metadata_json IS
  'JSONB livre. Campos de campanha: campaign_attempts (int), campaign_next_retry_at (timestamptz ISO). '
  'Campos de claim: campaign_sending_started_at. Campo de inbox: replied_counted.';

-- 2. RPC retry_failed_campaign_messages
--    Re-enfileira mensagens failed de campanha cujo campaign_attempts < p_max_attempts
--    E next_retry_at e null ou ja venceu.
--    Backoff linear: next_retry_at = now() + (attempts * 2min).
--    SECURITY DEFINER; acesso so para service_role.
CREATE OR REPLACE FUNCTION retry_failed_campaign_messages(
  p_campaign_id UUID,
  p_max_attempts INT DEFAULT 3
)
RETURNS INT  -- numero de mensagens re-enfileiradas
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT := 0;
BEGIN
  WITH eligible AS (
    SELECT id,
           COALESCE((metadata_json->>'campaign_attempts')::INT, 0) AS attempts
    FROM messages_crmecoup
    WHERE campaign_id = p_campaign_id
      AND status = 'failed'
      AND COALESCE((metadata_json->>'campaign_attempts')::INT, 0) < p_max_attempts
      AND (
        metadata_json->>'campaign_next_retry_at' IS NULL
        OR (metadata_json->>'campaign_next_retry_at')::TIMESTAMPTZ <= NOW()
      )
  ),
  updated AS (
    UPDATE messages_crmecoup m
    SET
      status = 'queued',
      error_json = NULL,
      metadata_json = COALESCE(m.metadata_json, '{}'::jsonb)
        || jsonb_build_object(
             'campaign_attempts', e.attempts,
             'campaign_next_retry_at', (NOW() + (e.attempts * INTERVAL '2 minutes'))::TEXT
           )
    FROM eligible e
    WHERE m.id = e.id
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM updated;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION retry_failed_campaign_messages(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION retry_failed_campaign_messages(UUID, INT) TO service_role;

-- 3. RPC retry_failed_boost_leads
--    Re-enfileira leads failed cujo attempts < p_max_attempts e next_retry_at venceu.
--    Backoff linear: next_retry_at = now() + (attempts * 2min).
CREATE OR REPLACE FUNCTION retry_failed_boost_leads(
  p_boost_id UUID,
  p_max_attempts INT DEFAULT 3
)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT := 0;
BEGIN
  WITH eligible AS (
    SELECT id, attempts
    FROM boost_leads_crmecoup
    WHERE boost_id = p_boost_id
      AND status = 'failed'
      AND attempts < p_max_attempts
      AND (
        next_retry_at IS NULL
        OR next_retry_at <= NOW()
      )
  ),
  updated AS (
    UPDATE boost_leads_crmecoup bl
    SET
      status = 'pending',
      error_message = NULL,
      processed_at = NULL,
      attempts = bl.attempts,
      next_retry_at = NOW() + (bl.attempts * INTERVAL '2 minutes')
    FROM eligible e
    WHERE bl.id = e.id
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM updated;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION retry_failed_boost_leads(UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION retry_failed_boost_leads(UUID, INT) TO service_role;

-- 4. RPC cancel_boost
--    Cancela um boost em running/paused/draft -> 'cancelled'.
--    Leads pending ficam 'skipped' (ja nao serao processados).
--    boosts_crmecoup.status e TEXT sem CHECK rigido — 'cancelled' e aceito.
CREATE OR REPLACE FUNCTION cancel_boost(p_boost_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rows INT := 0;
BEGIN
  UPDATE boosts_crmecoup
  SET status = 'cancelled', completed_at = NOW()
  WHERE id = p_boost_id
    AND status IN ('running', 'paused', 'draft')
  RETURNING 1
  INTO v_rows;

  IF v_rows > 0 THEN
    -- Leads pending -> skipped (processados nao sao afetados)
    UPDATE boost_leads_crmecoup
    SET status = 'skipped',
        error_message = 'boost cancelled',
        processed_at = NOW()
    WHERE boost_id = p_boost_id
      AND status = 'pending';
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION cancel_boost(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION cancel_boost(UUID) TO service_role;

-- 5. View v_unified_dispatch_queue (observabilidade; read-only)
--    UNION de campanhas e boosts — permite painel unificado com flag ON.
--    A view em si e sempre criada; o painel frontend so a consulta quando flag ON.
CREATE OR REPLACE VIEW v_unified_dispatch_queue AS
  SELECT
    c.id,
    'campaign'::TEXT AS kind,
    c.org_id,
    c.status,
    c.name,
    c.total_contacts   AS total,
    c.sent_count       AS successful,
    c.failed_count     AS failed,
    c.started_at,
    c.completed_at
  FROM campaigns_crmecoup c
  WHERE c.status NOT IN ('draft', 'scheduled')

  UNION ALL

  SELECT
    b.id,
    'boost'::TEXT AS kind,
    b.org_id,
    b.status,
    b.name,
    b.total_leads    AS total,
    b.successful_leads AS successful,
    b.failed_leads   AS failed,
    b.started_at,
    b.completed_at
  FROM boosts_crmecoup b
  WHERE b.status NOT IN ('draft');

COMMENT ON VIEW v_unified_dispatch_queue IS
  'Vista unificada de fila de despacho (campanhas + impulsos). '
  'Usada pelo painel unificado quando flag campaigns_unified_engine=true. '
  'Inclui status running/paused/cancelled/completed/failed de ambos os tipos.';
