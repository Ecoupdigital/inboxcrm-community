-- Visao por vendedor no dashboard B2B (Pincbar-only).
-- Coluna omie_vendedor_* no pedido + by_vendedor na RPC orders_dashboard_metrics.
-- NUNCA aplicar no SaaS (YOUR_PROJECT_REF).

ALTER TABLE public.orders_crmecoup
  ADD COLUMN IF NOT EXISTS omie_vendedor_code BIGINT,
  ADD COLUMN IF NOT EXISTS omie_vendedor_name TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_org_vendedor
  ON public.orders_crmecoup(org_id, omie_vendedor_code)
  WHERE omie_vendedor_code IS NOT NULL;

COMMENT ON COLUMN public.orders_crmecoup.omie_vendedor_code IS
  'Codigo do vendedor Omie (informacoes_adicionais.codVend do pedido). Dashboard B2B por vendedor.';
COMMENT ON COLUMN public.orders_crmecoup.omie_vendedor_name IS
  'Nome do vendedor Omie (ListarVendedores) denormalizado no import. Display no dashboard.';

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
  sales AS (
    SELECT o.id, o.contact_id, o.order_date, o.total,
           o.omie_vendedor_code, o.omie_vendedor_name
    FROM public.orders_crmecoup o
    WHERE o.org_id = p_org_id
      AND o.status IN ('synced','imported')
      AND (p_from IS NULL OR o.order_date >= p_from)
      AND (p_to   IS NULL OR o.order_date <= p_to)
  ),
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
  ),
  by_vendedor AS (
    SELECT
      COALESCE(s.omie_vendedor_code::text, 'sem-vendedor') AS key,
      COALESCE(
        NULLIF(max(s.omie_vendedor_name), ''),
        CASE
          WHEN s.omie_vendedor_code IS NULL THEN 'Sem vendedor'
          ELSE 'Vendedor ' || s.omie_vendedor_code::text
        END
      ) AS name,
      COALESCE(sum(s.total), 0)::numeric AS revenue,
      count(*)::bigint                   AS count
    FROM sales s
    GROUP BY s.omie_vendedor_code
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
    'by_vendedor',   COALESCE((SELECT jsonb_agg(to_jsonb(v)  ORDER BY v.revenue DESC)  FROM by_vendedor v),    '[]'::jsonb),
    'generated_at', now()
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.orders_dashboard_metrics IS
  'Dashboard B2B pedidos: KPIs, mensal, top clientes/produtos, UF e por vendedor Omie (codVend). Pincbar-only.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='orders_crmecoup' AND column_name='omie_vendedor_code'
  ) THEN
    RAISE EXCEPTION 'omie_vendedor_code nao criada';
  END IF;
  RAISE NOTICE 'Migration orders_vendedor_dashboard OK';
END $$;
