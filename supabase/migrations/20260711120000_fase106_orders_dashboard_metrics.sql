-- Fase 106 Plano 01: RPC orders_dashboard_metrics (agregacao do dashboard B2B de pedidos).
-- =============================================================================================
-- MODULO B2B / PINCBAR-ONLY. NUNCA aplicar no SaaS (YOUR_PROJECT_REF).
-- Aplicar SOMENTE na instancia ExampleCorp (YOUR_PROJECT_REF) via psql + registro em
-- supabase_migrations.schema_migrations (convencao go-forward do INSTALL.md secao 12).
-- Guard identico ao search_orders (fase 94-02): service_role OU authenticated com acesso a org;
-- anon/sem-acesso recebe 42501. Base de venda = status IN ('synced','imported') (regra fase 92).
-- =============================================================================================

CREATE INDEX IF NOT EXISTS idx_orders_org_status_date
  ON public.orders_crmecoup(org_id, status, order_date);

CREATE OR REPLACE FUNCTION public.orders_dashboard_metrics(
  p_org_id uuid,
  p_from   date DEFAULT NULL,
  p_to     date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_result jsonb;
  v_is_service_role boolean;
BEGIN
  -- Guard (copia fiel do search_orders 94-02). COALESCE: em psql o claim e NULL.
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

  WITH
  -- Pedidos de venda da org no periodo (base de receita/ticket).
  sales AS (
    SELECT o.id, o.contact_id, o.order_date, o.total
    FROM public.orders_crmecoup o
    WHERE o.org_id = p_org_id
      AND o.status IN ('synced','imported')
      AND (p_from IS NULL OR o.order_date >= p_from)
      AND (p_to   IS NULL OR o.order_date <= p_to)
  ),
  -- Rank do pedido no historico TOTAL de vendas do contato (novos vs recorrentes).
  ranked_all AS (
    SELECT o.id,
           row_number() OVER (PARTITION BY o.contact_id
                              ORDER BY o.order_date ASC, o.id ASC) AS rn
    FROM public.orders_crmecoup o
    WHERE o.org_id = p_org_id
      AND o.status IN ('synced','imported')
  ),
  kpis AS (
    SELECT
      COALESCE(sum(s.total), 0)::numeric        AS revenue,
      count(*)::bigint                          AS order_count,
      count(*) FILTER (WHERE r.rn = 1)::bigint  AS new_orders
    FROM sales s
    JOIN ranked_all r ON r.id = s.id
  ),
  monthly AS (
    SELECT to_char(date_trunc('month', s.order_date), 'YYYY-MM') AS month,
           COALESCE(sum(s.total), 0)::numeric AS revenue,
           count(*)::bigint                   AS count
    FROM sales s
    GROUP BY 1
    ORDER BY 1
  ),
  top_customers AS (
    SELECT
      COALESCE(NULLIF(c.cnpj, ''), 'contact:' || s.contact_id::text) AS key,
      NULLIF(c.cnpj, '')                    AS cnpj,
      COALESCE(min(c.name), 'Sem contato')  AS name,
      COALESCE(sum(s.total), 0)::numeric    AS revenue,
      count(*)::bigint                      AS count
    FROM sales s
    LEFT JOIN public.contacts_crmecoup c ON c.id = s.contact_id
    GROUP BY 1, 2
    ORDER BY revenue DESC
    LIMIT 10
  ),
  top_products AS (
    SELECT
      COALESCE(i.omie_product_code, i.product_id::text)   AS code,
      COALESCE(min(i.name), 'Sem descricao')              AS name,
      COALESCE(sum(i.quantity * i.unit_price), 0)::numeric AS revenue,
      COALESCE(sum(i.quantity), 0)::numeric               AS quantity
    FROM public.order_items_crmecoup i
    JOIN sales s ON s.id = i.order_id
    GROUP BY 1
    ORDER BY revenue DESC
    LIMIT 10
  ),
  by_uf AS (
    SELECT
      upper(trim(c.attributes_json ->> 'uf')) AS uf,
      COALESCE(sum(s.total), 0)::numeric      AS revenue,
      count(*)::bigint                        AS count
    FROM sales s
    JOIN public.contacts_crmecoup c ON c.id = s.contact_id
    WHERE NULLIF(trim(COALESCE(c.attributes_json ->> 'uf', '')), '') IS NOT NULL
    GROUP BY 1
    ORDER BY revenue DESC
  )
  SELECT jsonb_build_object(
    'kpis', (
      SELECT jsonb_build_object(
        'revenue', k.revenue,
        'order_count', k.order_count,
        'ticket_medio', CASE WHEN k.order_count > 0 THEN round(k.revenue / k.order_count, 2) ELSE 0 END,
        'new_orders', k.new_orders,
        'returning_orders', k.order_count - k.new_orders
      ) FROM kpis k
    ),
    'monthly',       COALESCE((SELECT jsonb_agg(to_jsonb(m)  ORDER BY m.month)         FROM monthly m),        '[]'::jsonb),
    'top_customers', COALESCE((SELECT jsonb_agg(to_jsonb(tc) ORDER BY tc.revenue DESC) FROM top_customers tc), '[]'::jsonb),
    'top_products',  COALESCE((SELECT jsonb_agg(to_jsonb(tp) ORDER BY tp.revenue DESC) FROM top_products tp),  '[]'::jsonb),
    'by_uf',         COALESCE((SELECT jsonb_agg(to_jsonb(u)  ORDER BY u.revenue DESC)  FROM by_uf u),          '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.orders_dashboard_metrics(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.orders_dashboard_metrics(uuid, date, date) TO authenticated, service_role;

COMMENT ON FUNCTION public.orders_dashboard_metrics IS
  'Fase 106-01 (B2B/ExampleCorp-only): agregacao do dashboard de pedidos. KPIs (receita, nro pedidos, ticket medio, novos vs recorrentes), serie mensal, top clientes por CNPJ, top produtos por omie_product_code, receita/contagem por UF. Base status IN (synced,imported). Guard identico ao search_orders 94-02. NUNCA aplicar no SaaS.';

DO $$
BEGIN
  IF to_regprocedure('public.orders_dashboard_metrics(uuid, date, date)') IS NULL THEN
    RAISE EXCEPTION 'orders_dashboard_metrics nao criada';
  END IF;
  RAISE NOTICE 'Migration 106-01 OK: orders_dashboard_metrics criada';
END $$;
