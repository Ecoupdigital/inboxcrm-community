-- Fase 94 Plano 02: RPC search_orders (listagem server-side de pedidos B2B).
-- Modulo B2B: NUNCA aplicar no SaaS; instancia Pincbar via psql (politica CLAUDE.md).
-- Guard identico ao search_contacts (hardening 72-05): claim JWT service_role OU
-- authenticated com acesso a org; anon/sem-acesso recebe 42501.

CREATE INDEX IF NOT EXISTS idx_orders_org_date
  ON public.orders_crmecoup(org_id, order_date DESC);

CREATE OR REPLACE FUNCTION public.search_orders(
  p_org_id    uuid,
  p_search    text DEFAULT NULL,
  p_status    text DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to   date DEFAULT NULL,
  p_sort      text DEFAULT 'date_desc',
  p_limit     int  DEFAULT 50,
  p_offset    int  DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_rows   jsonb;
  v_total  bigint;
  v_sum    numeric;
  v_failed bigint;
  v_digits text := NULLIF(regexp_replace(COALESCE(p_search, ''), '\D', '', 'g'), '');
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

  IF p_status IS NOT NULL
     AND p_status NOT IN ('draft','submitted','synced','sync_failed','imported') THEN
    RAISE EXCEPTION 'invalid status' USING ERRCODE = '22023';
  END IF;

  WITH base AS (
    SELECT o.*,
           c.id AS c_id, c.name AS c_name, c.cnpj AS c_cnpj,
           d.id AS d_id, d.title AS d_title
    FROM public.orders_crmecoup o
    LEFT JOIN public.contacts_crmecoup c ON c.id = o.contact_id
    LEFT JOIN public.deals_crmecoup    d ON d.id = o.deal_id
    WHERE o.org_id = p_org_id
      AND (p_status    IS NULL OR o.status = p_status)
      AND (p_date_from IS NULL OR o.order_date >= p_date_from)
      AND (p_date_to   IS NULL OR o.order_date <= p_date_to)
      AND (
        p_search IS NULL OR p_search = ''
        OR c.name ILIKE '%' || p_search || '%'
        OR (v_digits IS NOT NULL AND c.cnpj LIKE '%' || v_digits || '%')
        OR o.omie_order_number ILIKE '%' || p_search || '%'
      )
  )
  SELECT
    (SELECT count(*) FROM base),
    (SELECT COALESCE(sum(total), 0) FROM base),
    COALESCE(
      (
        SELECT jsonb_agg(to_jsonb(r))
        FROM (
          SELECT b.id, b.deal_id, b.contact_id, b.status,
                 b.omie_order_id, b.omie_order_number, b.omie_etapa,
                 b.order_date, b.subtotal, b.discount, b.addition, b.freight, b.total,
                 b.sync_error, b.sync_attempts, b.submitted_at, b.synced_at, b.created_at,
                 CASE WHEN b.c_id IS NULL THEN NULL
                      ELSE jsonb_build_object('id', b.c_id, 'name', b.c_name, 'cnpj', b.c_cnpj)
                 END AS contact,
                 CASE WHEN b.d_id IS NULL THEN NULL
                      ELSE jsonb_build_object('id', b.d_id, 'title', b.d_title)
                 END AS deal
          FROM base b
          ORDER BY
            CASE WHEN p_sort = 'date_asc'   THEN b.order_date END ASC,
            CASE WHEN p_sort = 'total_desc' THEN b.total      END DESC,
            CASE WHEN p_sort = 'total_asc'  THEN b.total      END ASC,
            CASE WHEN p_sort NOT IN ('date_asc','total_desc','total_asc')
                 THEN b.order_date END DESC,
            b.created_at DESC, b.id DESC
          LIMIT  GREATEST(p_limit, 1)
          OFFSET GREATEST(p_offset, 0)
        ) r
      ),
      '[]'::jsonb
    )
  INTO v_total, v_sum, v_rows;

  -- Contagem global de sync_failed da org (alerta do topo), independente dos filtros.
  SELECT count(*) INTO v_failed
    FROM public.orders_crmecoup
   WHERE org_id = p_org_id AND status = 'sync_failed';

  RETURN jsonb_build_object(
    'total', v_total, 'sum_total', v_sum, 'failed_count', v_failed, 'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.search_orders(uuid, text, text, date, date, text, int, int)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_orders(uuid, text, text, date, date, text, int, int)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.search_orders IS
  'Fase 94-02: listagem paginada de pedidos B2B com busca por cliente (nome/CNPJ) e nro Omie, filtros de status/periodo, sort data/valor, total+soma do filtro e failed_count global. Guard identico ao search_contacts 72-05.';

-- Post-check fail-fast (modelo das migrations 92)
DO $$
BEGIN
  IF to_regprocedure('public.search_orders(uuid, text, text, date, date, text, int, int)') IS NULL THEN
    RAISE EXCEPTION 'search_orders nao criada';
  END IF;
  RAISE NOTICE 'Migration 94-02 OK: search_orders criada';
END $$;
