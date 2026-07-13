-- Fase 100-04 ENG-01 (Opção A): pausa por-branch (resume_at/current_node_id/context_snapshot
-- são SLOT ÚNICO → branches paralelos se sobrescrevem). CLAUDE.md "DOIS ALVOS DE DEPLOY":
-- CRIADA, NÃO aplicada em NENHUM banco. Executor/cron = passo FUTURO owner-gated (runbook).
CREATE TABLE IF NOT EXISTS public.automation_execution_waits_crmecoup (
  id               UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  execution_id     UUID NOT NULL REFERENCES automation_executions_crmecoup(id) ON DELETE CASCADE,
  org_id           UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
  node_id          UUID NOT NULL REFERENCES automation_nodes_crmecoup(id) ON DELETE CASCADE,
  resume_at        TIMESTAMPTZ NOT NULL,
  context_snapshot JSONB,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resumed','failed')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resumed_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_execution_waits_due ON public.automation_execution_waits_crmecoup(resume_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_execution_waits_execution ON public.automation_execution_waits_crmecoup(execution_id);
ALTER TABLE public.automation_execution_waits_crmecoup ENABLE ROW LEVEL SECURITY;
CREATE POLICY automation_execution_waits_org_isolation ON public.automation_execution_waits_crmecoup
  USING (org_id = current_setting('app.current_org_id', true)::uuid);
COMMENT ON TABLE public.automation_execution_waits_crmecoup IS
  'Fase 100-04 ENG-01 Opção A (OWNER-GATED): pausa por-branch 1:N. Inerte até executor/cron alterados (runbook) + migration aplicada.';
