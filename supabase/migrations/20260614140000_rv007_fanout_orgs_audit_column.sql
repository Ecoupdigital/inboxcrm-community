-- RV-007 (onda 1, follow-up): o fan-out (70-06) gravava a auditoria de orgs afetadas no campo
-- `error_text` (semântica errada — é campo de erro). Coluna dedicada aditiva e nullable.
-- Backward-compat: nada lê a coluna ainda; o webhook passa a escrever aqui em vez de error_text.
ALTER TABLE public.uazapi_webhook_events_crmecoup
  ADD COLUMN IF NOT EXISTS fanout_orgs text[];

COMMENT ON COLUMN public.uazapi_webhook_events_crmecoup.fanout_orgs
  IS 'RV-007: orgs que receberam clone via fan-out (auditoria de sucesso, não erro).';
