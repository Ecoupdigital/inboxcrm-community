-- ============================================================================
-- Migration: Audit Log Triggers em 11 Tabelas Sensiveis -- Fase 21 (Plano 21-04)
-- ============================================================================
-- Aplica trigger audit_log_write() em 11 tabelas sensiveis (RESEARCH 2.2).
-- AFTER INSERT OR UPDATE OR DELETE FOR EACH ROW.
-- Idempotente: DROP TRIGGER IF EXISTS antes de cada CREATE.
-- Ref: WL-21-04
-- Data: 2026-04-17
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_tables text[] := ARRAY[
    'contacts_crmecoup',
    'deals_crmecoup',
    'messages_crmecoup',
    'channels_crmecoup',
    'automations_crmecoup',
    'ai_configurations_crmecoup',
    'memberships_crmecoup',
    'ai_agents_crmecoup',
    'knowledge_base_crmecoup',
    'campaigns_crmecoup',
    'pipelines_crmecoup'
  ];
  v_table text;
  v_exists boolean;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    -- Pre-flight: confirma que a tabela existe (defesa contra typo)
    SELECT EXISTS(
      SELECT 1 FROM pg_class
      WHERE relname = v_table
        AND relnamespace = 'public'::regnamespace
    ) INTO v_exists;

    IF NOT v_exists THEN
      RAISE EXCEPTION 'Tabela public.% nao existe -- nao pode aplicar trigger', v_table;
    END IF;

    EXECUTE format(
      'DROP TRIGGER IF EXISTS audit_trigger ON public.%I',
      v_table
    );
    EXECUTE format(
      'CREATE TRIGGER audit_trigger
         AFTER INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH ROW
         EXECUTE FUNCTION public.audit_log_write()',
      v_table
    );
    RAISE NOTICE 'Installed audit_trigger on public.%', v_table;
  END LOOP;
END $$;

-- ========================================================================
-- POST-CHECK FAIL-FAST
-- ========================================================================

DO $$
DECLARE
  v_trigger_count int;
  v_expected_tables text[] := ARRAY[
    'contacts_crmecoup', 'deals_crmecoup', 'messages_crmecoup',
    'channels_crmecoup', 'automations_crmecoup', 'ai_configurations_crmecoup',
    'memberships_crmecoup', 'ai_agents_crmecoup', 'knowledge_base_crmecoup',
    'campaigns_crmecoup', 'pipelines_crmecoup'
  ];
BEGIN
  SELECT count(*) INTO v_trigger_count
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  WHERE t.tgname = 'audit_trigger'
    AND NOT t.tgisinternal
    AND c.relname = ANY(v_expected_tables)
    AND c.relnamespace = 'public'::regnamespace;

  IF v_trigger_count <> 11 THEN
    RAISE EXCEPTION 'POST-CHECK FAIL: audit_trigger instalado em % tabelas (esperado 11)', v_trigger_count;
  END IF;

  RAISE NOTICE 'POST-CHECK OK: audit_trigger em % tabelas sensiveis', v_trigger_count;
END $$;

COMMIT;
