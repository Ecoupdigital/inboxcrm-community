-- Fase 73-006: habilitar Realtime para campanhas e boosts.
-- Permite que o frontend receba atualizações de contadores/status sem refresh manual.

ALTER PUBLICATION supabase_realtime ADD TABLE campaigns_crmecoup;
ALTER PUBLICATION supabase_realtime ADD TABLE boosts_crmecoup;

COMMENT ON TABLE campaigns_crmecoup IS
  'Campanhas de mensagens em massa. Realtime habilitado (Fase 73-006) para progresso ao vivo.';
