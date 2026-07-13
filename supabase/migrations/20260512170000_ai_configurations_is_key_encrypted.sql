-- Adiciona coluna is_key_encrypted em ai_configurations_crmecoup
-- save-ai-config (Fase 29) tenta upsert is_key_encrypted=true mas a coluna
-- nao existia. Resultado: erro PGRST204 "Could not find the 'is_key_encrypted'
-- column" ao salvar config OpenAI/Claude/Gemini em organizacao nova.

ALTER TABLE ai_configurations_crmecoup
  ADD COLUMN IF NOT EXISTS is_key_encrypted BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN ai_configurations_crmecoup.is_key_encrypted IS
  'True quando api_key_encrypted foi gerado via AES-256-GCM (Fase 29). Configs antigas (false) tem chave plaintext.';
