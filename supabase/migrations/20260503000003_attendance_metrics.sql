-- =====================================================
-- HOAA-30-09: Views de Metricas + Cron Refresh
-- =====================================================

-- 1. View materializada v_attendance_metrics (1 row por org por dia, ultimos 30d)
DROP MATERIALIZED VIEW IF EXISTS v_attendance_metrics;

CREATE MATERIALIZED VIEW v_attendance_metrics AS
WITH days AS (
  SELECT generate_series(
    (CURRENT_DATE - INTERVAL '30 days')::date,
    CURRENT_DATE,
    INTERVAL '1 day'
  )::date AS metric_date
),
org_days AS (
  SELECT o.id AS org_id, d.metric_date
    FROM organizations_crmecoup o
    CROSS JOIN days d
),
conv_metrics AS (
  SELECT
    c.org_id,
    DATE(c.created_at) AS metric_date,
    COUNT(*) AS total_conversations,
    COUNT(*) FILTER (WHERE c.handed_over_at IS NOT NULL) AS conversations_with_handoff,
    AVG(EXTRACT(EPOCH FROM (c.first_attendant_message_at - c.handed_over_at)))
      FILTER (WHERE c.first_attendant_message_at IS NOT NULL AND c.handed_over_at IS NOT NULL)
      AS avg_time_to_pickup_seconds
  FROM conversations_crmecoup c
  WHERE c.created_at >= CURRENT_DATE - INTERVAL '30 days'
  GROUP BY c.org_id, DATE(c.created_at)
),
handover_reasons AS (
  SELECT
    c.org_id,
    DATE(c.handed_over_at) AS metric_date,
    jsonb_object_agg(reason_key, cnt) AS top_handover_reasons
  FROM (
    SELECT DISTINCT
      org_id,
      handed_over_at,
      COALESCE(handover_reason, '(sem motivo)') AS reason_key,
      COUNT(*) OVER (PARTITION BY org_id, DATE(handed_over_at), COALESCE(handover_reason,'(sem motivo)')) AS cnt
    FROM conversations_crmecoup
    WHERE handed_over_at >= CURRENT_DATE - INTERVAL '30 days'
  ) c
  GROUP BY c.org_id, DATE(c.handed_over_at)
),
return_metrics AS (
  SELECT
    org_id,
    DATE(created_at) AS metric_date,
    COUNT(*) FILTER (WHERE action='human_to_ai') AS return_to_ai_count
  FROM handover_logs_crmecoup
  WHERE created_at >= CURRENT_DATE - INTERVAL '30 days'
  GROUP BY org_id, DATE(created_at)
),
attendant_metrics AS (
  SELECT
    org_id,
    COUNT(*) FILTER (WHERE is_attendant = true AND is_available = true) AS attendants_active,
    COUNT(*) FILTER (WHERE is_attendant = true AND is_available = false) AS attendants_offline
  FROM memberships_crmecoup
  GROUP BY org_id
)
SELECT
  od.org_id,
  od.metric_date,
  COALESCE(cm.total_conversations, 0) AS total_conversations,
  COALESCE(cm.conversations_with_handoff, 0) AS conversations_with_handoff,
  CASE WHEN COALESCE(cm.total_conversations,0) > 0
    THEN ROUND(100.0 * COALESCE(cm.conversations_with_handoff,0) / cm.total_conversations, 2)
    ELSE 0 END AS handoff_rate,
  cm.avg_time_to_pickup_seconds,
  hr.top_handover_reasons,
  COALESCE(rm.return_to_ai_count, 0) AS return_to_ai_count,
  CASE WHEN COALESCE(cm.conversations_with_handoff,0) > 0
    THEN ROUND(100.0 * COALESCE(rm.return_to_ai_count,0) / cm.conversations_with_handoff, 2)
    ELSE 0 END AS return_to_ai_rate,
  COALESCE(am.attendants_active, 0) AS attendants_active,
  COALESCE(am.attendants_offline, 0) AS attendants_offline
FROM org_days od
LEFT JOIN conv_metrics cm ON cm.org_id = od.org_id AND cm.metric_date = od.metric_date
LEFT JOIN handover_reasons hr ON hr.org_id = od.org_id AND hr.metric_date = od.metric_date
LEFT JOIN return_metrics rm ON rm.org_id = od.org_id AND rm.metric_date = od.metric_date
LEFT JOIN attendant_metrics am ON am.org_id = od.org_id;

CREATE UNIQUE INDEX idx_v_attendance_metrics_pk
  ON v_attendance_metrics (org_id, metric_date);

COMMENT ON MATERIALIZED VIEW v_attendance_metrics IS
  'HOAA-30-09: 1 row por org por dia, ultimos 30 dias. Refresh hourly via pg_cron.';

-- 2. View ao vivo v_attendant_workload (NAO materializada)
CREATE OR REPLACE VIEW v_attendant_workload AS
SELECT
  m.id AS membership_id,
  m.org_id,
  m.user_id,
  m.is_available,
  m.max_concurrent_chats,
  m.last_assigned_at,
  m.attendant_channels,
  COALESCE(load.cnt, 0) AS current_load,
  COALESCE(today.cnt, 0) AS conversations_today,
  today.avg_response_time_seconds AS avg_response_time_today_seconds
FROM memberships_crmecoup m
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS cnt
    FROM conversations_crmecoup c
   WHERE c.org_id = m.org_id AND c.assignee_id = m.user_id AND c.status = 'open'
) load ON true
LEFT JOIN LATERAL (
  SELECT
    COUNT(*) AS cnt,
    AVG(EXTRACT(EPOCH FROM (c.first_attendant_message_at - c.handed_over_at)))
      FILTER (WHERE c.first_attendant_message_at IS NOT NULL AND c.handed_over_at IS NOT NULL)
      AS avg_response_time_seconds
    FROM conversations_crmecoup c
   WHERE c.org_id = m.org_id
     AND c.assignee_id = m.user_id
     AND DATE(c.created_at) = CURRENT_DATE
) today ON true
WHERE m.is_attendant = true;

COMMENT ON VIEW v_attendant_workload IS
  'HOAA-30-09: dados ao vivo por atendente (carga atual, conversas hoje, tempo medio de resposta).';

-- 3. Cron refresh hourly
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule('refresh-attendance-metrics');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'refresh-attendance-metrics',
  '0 * * * *',
  $$REFRESH MATERIALIZED VIEW CONCURRENTLY v_attendance_metrics$$
);

-- 4. Funcoes SECURITY DEFINER (controle de acesso para materialized view)
-- Materialized views nao suportam RLS direto. Solucao: funcoes SECURITY DEFINER
-- que checam permissao antes de retornar dados.
CREATE OR REPLACE FUNCTION get_attendance_metrics(p_org_id UUID, p_days INT DEFAULT 30)
RETURNS SETOF v_attendance_metrics
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE user_id = auth.uid() AND org_id = p_org_id AND role IN ('owner','admin')
  ) THEN
    RAISE EXCEPTION 'Permissao negada';
  END IF;
  RETURN QUERY
  SELECT * FROM v_attendance_metrics
   WHERE org_id = p_org_id
     AND metric_date >= CURRENT_DATE - (p_days * INTERVAL '1 day')
   ORDER BY metric_date DESC;
END;
$$;

CREATE OR REPLACE FUNCTION get_attendant_workload(p_org_id UUID)
RETURNS SETOF v_attendant_workload
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM memberships_crmecoup
    WHERE user_id = auth.uid() AND org_id = p_org_id AND role IN ('owner','admin')
  ) THEN
    RAISE EXCEPTION 'Permissao negada';
  END IF;
  RETURN QUERY SELECT * FROM v_attendant_workload WHERE org_id = p_org_id;
END;
$$;

-- 5. Initial refresh
REFRESH MATERIALIZED VIEW v_attendance_metrics;

-- POST-CHECK
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_matviews WHERE matviewname = 'v_attendance_metrics') THEN
    RAISE EXCEPTION 'Post-check: materialized view nao criada';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'refresh-attendance-metrics') THEN
    RAISE EXCEPTION 'Post-check: cron refresh-attendance-metrics nao agendado';
  END IF;
  RAISE NOTICE 'HOAA-30-09 OK: matview + view + cron + 2 fns';
END $$;
