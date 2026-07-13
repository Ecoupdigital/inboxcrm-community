-- Fase 93 Plano 05: RPCs de leitura RFM (rfm_summary + rfm_list).
-- MODULO B2B/PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Deploy SO na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + INSERT em
-- schema_migrations, owner-gated (ver 93-06 runbook). Guard IDENTICO ao
-- search_orders (94-02): claim JWT service_role OU authenticated com acesso
-- a org; anon/sem-acesso recebe 42501.

-- BLOCO 1: rfm_summary — distribuicao por segmento + saude geral da org.
CREATE OR REPLACE FUNCTION public.rfm_summary(
  p_org_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_distribution   jsonb;
  v_at_risk_count  bigint;
  v_total          bigint;
  v_score_method   text;
  v_computed_at    timestamptz;
  v_is_service_role boolean;
BEGIN
  -- COALESCE: fora do PostgREST (psql) o claim e NULL; NULL nao pode liberar acesso.
  v_is_service_role := COALESCE(
    current_setting('request.jwt.claims', true)::json ->> 'role', ''
  ) = 'service_role';

  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('segment', s.segment, 'count', s.cnt)),
    '[]'::jsonb
  )
  INTO v_distribution
  FROM (
    SELECT segment, count(*) AS cnt
    FROM public.contact_rfm_crmecoup
    WHERE org_id = p_org_id
    GROUP BY segment
  ) s;

  SELECT count(*), count(*) FILTER (WHERE at_risk = true), max(computed_at)
    INTO v_total, v_at_risk_count, v_computed_at
  FROM public.contact_rfm_crmecoup
  WHERE org_id = p_org_id;

  -- score_method da linha mais recente (honestidade do metodo na UI).
  SELECT score_method INTO v_score_method
  FROM public.contact_rfm_crmecoup
  WHERE org_id = p_org_id
  ORDER BY computed_at DESC
  LIMIT 1;

  RETURN jsonb_build_object(
    'distribution', v_distribution,
    'at_risk_count', v_at_risk_count,
    'total', v_total,
    'score_method', v_score_method,
    'computed_at', v_computed_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rfm_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rfm_summary(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.rfm_summary IS
  'Fase 93-05: distribuicao RFM por segmento + at_risk_count/total/score_method/computed_at da org. Guard identico ao search_orders 94-02.';

-- BLOCO 2: rfm_list — lista paginada de clientes RFM, filtravel por segmento e at_risk.
CREATE OR REPLACE FUNCTION public.rfm_list(
  p_org_id  uuid,
  p_segment text DEFAULT NULL,
  p_at_risk boolean DEFAULT NULL,
  p_limit   int DEFAULT 50,
  p_offset  int DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_rows  jsonb;
  v_total bigint;
  v_is_service_role boolean;
BEGIN
  v_is_service_role := COALESCE(
    current_setting('request.jwt.claims', true)::json ->> 'role', ''
  ) = 'service_role';

  IF NOT v_is_service_role THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    IF NOT public.user_has_org_access_crmecoup(auth.uid(), p_org_id) THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_segment IS NOT NULL
     AND p_segment NOT IN ('campeao','leal','potencial','novo','em_risco','hibernando','perdido') THEN
    RAISE EXCEPTION 'invalid segment' USING ERRCODE = '22023';
  END IF;

  WITH base AS (
    SELECT r.contact_id, r.segment, r.r_score, r.f_score, r.m_score,
           r.recency_days, r.frequency, r.monetary, r.orders_count,
           r.avg_cycle_days, r.at_risk, r.risk_reason, r.last_order_at,
           c.name AS c_name, c.cnpj AS c_cnpj
    FROM public.contact_rfm_crmecoup r
    JOIN public.contacts_crmecoup c ON c.id = r.contact_id
    WHERE r.org_id = p_org_id
      AND (p_segment IS NULL OR r.segment = p_segment)
      AND (p_at_risk IS NULL OR r.at_risk = p_at_risk)
  )
  SELECT
    (SELECT count(*) FROM base),
    COALESCE(
      (
        SELECT jsonb_agg(to_jsonb(r))
        FROM (
          SELECT b.contact_id, b.c_name AS name, b.c_cnpj AS cnpj, b.segment,
                 b.r_score, b.f_score, b.m_score, b.recency_days, b.frequency,
                 b.monetary, b.orders_count, b.avg_cycle_days, b.at_risk,
                 b.risk_reason, b.last_order_at
          FROM base b
          ORDER BY b.at_risk DESC, b.recency_days DESC NULLS LAST, b.monetary DESC, b.contact_id
          LIMIT  GREATEST(p_limit, 1)
          OFFSET GREATEST(p_offset, 0)
        ) r
      ),
      '[]'::jsonb
    )
  INTO v_total, v_rows;

  RETURN jsonb_build_object('total', v_total, 'rows', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.rfm_list(uuid, text, boolean, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rfm_list(uuid, text, boolean, int, int) TO authenticated, service_role;

COMMENT ON FUNCTION public.rfm_list IS
  'Fase 93-05: lista paginada de clientes RFM (join contacts_crmecoup pro nome/CNPJ), filtravel por segmento e at_risk. Guard identico ao search_orders 94-02.';

-- BLOCO 3: post-check fail-fast (modelo das migrations 92/94).
DO $$
BEGIN
  IF to_regprocedure('public.rfm_summary(uuid)') IS NULL THEN
    RAISE EXCEPTION 'rfm_summary nao criada';
  END IF;
  IF to_regprocedure('public.rfm_list(uuid, text, boolean, int, int)') IS NULL THEN
    RAISE EXCEPTION 'rfm_list nao criada';
  END IF;
  RAISE NOTICE 'Migration 93-05 OK: rfm_summary + rfm_list criadas';
END $$;
