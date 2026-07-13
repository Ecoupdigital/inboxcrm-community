-- Fase 74-02: distinguir execuções de dry-run (simulate) no histórico.
-- Aditiva e backward-compat: execuções existentes ficam is_simulation=false.

ALTER TABLE automation_executions_crmecoup
  ADD COLUMN IF NOT EXISTS is_simulation BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN automation_executions_crmecoup.is_simulation IS
  'true = execução de dry-run (simulate), sem side-effects. Fase 74-02.';

CREATE INDEX IF NOT EXISTS idx_automation_exec_is_simulation
  ON automation_executions_crmecoup(automation_id, is_simulation, started_at DESC);
