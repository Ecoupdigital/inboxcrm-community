-- =============================================================================
-- Fase 46-03: Audit log para mudancas em ai_tools_crmecoup
--
-- Rastreia INSERT/UPDATE/DELETE nas tools globais (e per-org).
-- Retencao de 90 dias via cron job mensal.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabela de audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_tools_change_log_crmecoup (
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  tool_id     uuid        REFERENCES ai_tools_crmecoup(id) ON DELETE SET NULL,
  tool_name   text        NOT NULL,
  changed_by  uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  change_type text        NOT NULL
    CONSTRAINT ai_tools_change_log_type_check
    CHECK (change_type IN ('insert', 'update', 'delete')),
  old_value   jsonb,
  new_value   jsonb,
  changed_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ai_tools_change_log_crmecoup_pkey PRIMARY KEY (id)
);

COMMENT ON TABLE ai_tools_change_log_crmecoup IS
  'Audit trail de mudancas em ai_tools_crmecoup. Retencao 90 dias.
   Introducido em fase 46-03. Complementa ai_tool_org_overrides da fase 46-02.';

COMMENT ON COLUMN ai_tools_change_log_crmecoup.tool_id IS
  'FK para ai_tools_crmecoup; SET NULL em DELETE para preservar o registro historico.';

COMMENT ON COLUMN ai_tools_change_log_crmecoup.changed_by IS
  'auth.uid() do usuario que fez a mudanca. NULL se trigger disparado por service role
   (migrations, edge functions) ou por cron.';

COMMENT ON COLUMN ai_tools_change_log_crmecoup.old_value IS
  'Snapshot da row ANTES da mudanca (NULL em INSERT).';

COMMENT ON COLUMN ai_tools_change_log_crmecoup.new_value IS
  'Snapshot da row APOS a mudanca (NULL em DELETE).';

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_ai_tools_change_log_name_at
  ON ai_tools_change_log_crmecoup (tool_name, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_tools_change_log_user
  ON ai_tools_change_log_crmecoup (changed_by);

-- Index para purga eficiente por data
CREATE INDEX IF NOT EXISTS idx_ai_tools_change_log_changed_at
  ON ai_tools_change_log_crmecoup (changed_at);

-- ---------------------------------------------------------------------------
-- 3. RLS: somente super_admin le; trigger usa security definer (sem RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE ai_tools_change_log_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admin reads audit log" ON ai_tools_change_log_crmecoup;
CREATE POLICY "Super admin reads audit log"
  ON ai_tools_change_log_crmecoup
  FOR SELECT
  USING (is_super_admin_crmecoup(auth.uid()));

-- Ninguem (exceto triggers SECURITY DEFINER) pode INSERT/UPDATE/DELETE diretamente
DROP POLICY IF EXISTS "No direct writes to audit log" ON ai_tools_change_log_crmecoup;
CREATE POLICY "No direct writes to audit log"
  ON ai_tools_change_log_crmecoup
  FOR ALL
  USING (false)
  WITH CHECK (false);

-- ---------------------------------------------------------------------------
-- 4. Funcao trigger de auditoria (SECURITY DEFINER = bypassa RLS)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION log_ai_tools_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (NEW.id, NEW.name, auth.uid(), 'insert', NULL, to_jsonb(NEW));
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    -- Nao logar se so updated_at mudou (evita ruido de heartbeats)
    IF OLD IS DISTINCT FROM NEW AND (
      OLD.name IS DISTINCT FROM NEW.name OR
      OLD.description IS DISTINCT FROM NEW.description OR
      OLD.parameters_schema IS DISTINCT FROM NEW.parameters_schema OR
      OLD.is_active IS DISTINCT FROM NEW.is_active OR
      OLD.category IS DISTINCT FROM NEW.category OR
      OLD.org_id IS DISTINCT FROM NEW.org_id
    ) THEN
      INSERT INTO ai_tools_change_log_crmecoup
        (tool_id, tool_name, changed_by, change_type, old_value, new_value)
      VALUES
        (NEW.id, NEW.name, auth.uid(), 'update', to_jsonb(OLD), to_jsonb(NEW));
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (OLD.id, OLD.name, auth.uid(), 'delete', to_jsonb(OLD), NULL);
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION log_ai_tools_change() IS
  'Trigger SECURITY DEFINER que loga cada mudanca em ai_tools_crmecoup.
   Evita ruido logando UPDATE somente quando colunas relevantes mudam.';

-- ---------------------------------------------------------------------------
-- 5. Trigger na tabela principal
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_ai_tools_audit ON ai_tools_crmecoup;

CREATE TRIGGER trg_ai_tools_audit
  AFTER INSERT OR UPDATE OR DELETE ON ai_tools_crmecoup
  FOR EACH ROW EXECUTE FUNCTION log_ai_tools_change();

-- ---------------------------------------------------------------------------
-- 6. Funcao de purga (retencao 90 dias)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION purge_ai_tools_change_log_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM ai_tools_change_log_crmecoup
  WHERE changed_at < now() - interval '90 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RAISE NOTICE 'purge_ai_tools_change_log_cron: % rows deleted', v_deleted;
END;
$$;

COMMENT ON FUNCTION purge_ai_tools_change_log_cron() IS
  'Purga registros de audit log com mais de 90 dias. Executado mensalmente via pg_cron.';

-- ---------------------------------------------------------------------------
-- 7. pg_cron job mensal (1 de cada mes as 03:00 UTC)
--    Usa cron.schedule com nome unico — idempotente em re-run.
-- ---------------------------------------------------------------------------
SELECT cron.unschedule('purge-ai-tools-change-log')
WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'purge-ai-tools-change-log'
);

SELECT cron.schedule(
  'purge-ai-tools-change-log',  -- nome do job
  '0 3 1 * *',                  -- cron: 1o dia do mes, 03:00 UTC
  'SELECT purge_ai_tools_change_log_cron()'
);

COMMIT;
