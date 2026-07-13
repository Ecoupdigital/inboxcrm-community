-- Fase 82-01: indice funcional p/ lookup de canal por token_sha256 (resolucao nao-secreta do webhook
-- quando o payload traz token). Parcial (so linhas com a chave). Aditivo, sem mudanca de comportamento.
CREATE INDEX IF NOT EXISTS idx_channels_token_sha256
  ON public.channels_crmecoup ((config_json->>'token_sha256'))
  WHERE config_json ? 'token_sha256';
