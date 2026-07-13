-- ============================================================================
-- Migration: Audit Log Partitions Bootstrap -- Fase 21 (Plano 21-04)
-- ============================================================================
-- Cria funcoes helper (create_audit_partition + drop_old_audit_partitions)
-- e faz bootstrap das 3 particoes iniciais (mes corrente + 2 seguintes).
-- Idempotente: IF NOT EXISTS em tudo.
-- Ref: WL-21-04 / RESEARCH 2.2 item 5
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

-- ========================================================================
-- FUNCAO: create_audit_partition(p_month_start date)
-- ========================================================================
-- Cria particao `audit_log_crmecoup_YYYYMM` cobrindo [month_start, month_start + 1 month).
-- Idempotente: retorna sem erro se ja existe.
-- SECURITY DEFINER: pra ser chamada do cron sem permissoes especiais.
-- search_path fixo: mitiga function search path hijacking.

CREATE OR REPLACE FUNCTION public.create_audit_partition(p_month_start date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_partition_name text;
  v_start_ts timestamptz;
  v_end_ts timestamptz;
BEGIN
  v_partition_name := format('audit_log_crmecoup_%s', to_char(p_month_start, 'YYYYMM'));
  v_start_ts := p_month_start::timestamptz;
  v_end_ts := (p_month_start + interval '1 month')::timestamptz;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS public.%I PARTITION OF public.audit_log_crmecoup FOR VALUES FROM (%L) TO (%L)',
    v_partition_name, v_start_ts, v_end_ts
  );

  RAISE NOTICE 'Partition ready: % covers [%, %)', v_partition_name, v_start_ts, v_end_ts;
END;
$$;

COMMENT ON FUNCTION public.create_audit_partition(date) IS
  'Cria particao mensal em audit_log_crmecoup. Idempotente. Usado pelo cron diario.';

GRANT EXECUTE ON FUNCTION public.create_audit_partition(date) TO service_role;

-- ========================================================================
-- FUNCAO: drop_old_audit_partitions()
-- ========================================================================
-- Remove particoes cujo range e anterior a [now() - 365 days].
-- Retention via DROP PARTITION (RESEARCH 2.2 item 5) -- rapido, sem vacuum.
-- Nome da particao segue formato 'audit_log_crmecoup_YYYYMM';
-- extrai YYYYMM via regex e compara com cutoff de 365 dias atras.

CREATE OR REPLACE FUNCTION public.drop_old_audit_partitions()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  v_cutoff date := (now() - interval '365 days')::date;
  v_partition_month date;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_inherits i ON i.inhrelid = c.oid
    JOIN pg_class parent ON parent.oid = i.inhparent
    WHERE parent.relname = 'audit_log_crmecoup'
      AND parent.relnamespace = 'public'::regnamespace
      AND c.relname ~ '^audit_log_crmecoup_[0-9]{6}$'
  LOOP
    -- Extrair YYYYMM do nome e converter pra date (primeiro dia daquele mes)
    BEGIN
      v_partition_month := to_date(
        substring(r.relname from 'audit_log_crmecoup_(\d{6})'),
        'YYYYMM'
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Nao parseou particao %: %', r.relname, SQLERRM;
      CONTINUE;
    END;

    IF v_partition_month < date_trunc('month', v_cutoff)::date THEN
      EXECUTE format('DROP TABLE IF EXISTS public.%I', r.relname);
      RAISE NOTICE 'Dropped old partition: % (month %)', r.relname, v_partition_month;
    END IF;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.drop_old_audit_partitions() IS
  'Remove particoes de audit_log_crmecoup > 365 dias. Retention via DROP PARTITION (rapido, sem vacuum). Usado pelo cron diario.';

GRANT EXECUTE ON FUNCTION public.drop_old_audit_partitions() TO service_role;

-- ========================================================================
-- BOOTSTRAP: criar 3 particoes iniciais (mes corrente + 2 seguintes)
-- ========================================================================

DO $$
DECLARE
  v_month date := date_trunc('month', now())::date;
BEGIN
  PERFORM create_audit_partition(v_month);
  PERFORM create_audit_partition((v_month + interval '1 month')::date);
  PERFORM create_audit_partition((v_month + interval '2 months')::date);
END $$;

-- ========================================================================
-- POST-CHECK FAIL-FAST
-- ========================================================================

DO $$
DECLARE
  v_partition_count int;
  v_fn1_exists boolean;
  v_fn2_exists boolean;
BEGIN
  -- 1. Funcoes criadas
  SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname = 'create_audit_partition')
    INTO v_fn1_exists;
  IF NOT v_fn1_exists THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: create_audit_partition() nao criada';
  END IF;

  SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname = 'drop_old_audit_partitions')
    INTO v_fn2_exists;
  IF NOT v_fn2_exists THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: drop_old_audit_partitions() nao criada';
  END IF;

  -- 2. 3 particoes iniciais criadas
  SELECT count(*) INTO v_partition_count
    FROM pg_class c
    JOIN pg_inherits i ON i.inhrelid = c.oid
    JOIN pg_class parent ON parent.oid = i.inhparent
    WHERE parent.relname = 'audit_log_crmecoup'
      AND parent.relnamespace = 'public'::regnamespace;

  IF v_partition_count < 3 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_log_crmecoup tem % particoes (esperado >= 3)', v_partition_count;
  END IF;

  RAISE NOTICE 'POST-CHECK OK: 2 funcoes criadas, % particoes iniciais', v_partition_count;
END $$;

COMMIT;
