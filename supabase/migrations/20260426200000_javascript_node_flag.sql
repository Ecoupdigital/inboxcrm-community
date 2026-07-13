-- =====================================================
-- Fase 27 Plano 06: javascript node feature flag
--
-- Objetivo: introduzir feature flag por organization pra
-- liberar uso do nó javascript em automations. Default
-- false — liberado manualmente via super-admin após review
-- de segurança da org.
--
-- Truths:
--  - organizations_crmecoup.javascript_node_enabled boolean default false
--  - Executor checa flag antes de executar; rejeita com erro claro
--    se org não tiver liberada.
-- =====================================================

ALTER TABLE organizations_crmecoup
  ADD COLUMN IF NOT EXISTS javascript_node_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN organizations_crmecoup.javascript_node_enabled IS
  'Permite uso do nó javascript em automations. Default false. Liberar manualmente após review de segurança da org. Sandbox via Function constructor com globais bloqueados.';
