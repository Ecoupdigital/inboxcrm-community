-- =============================================================================
-- Fase 68-05 Task 2: Índices UNIQUE parciais para ai_conversation_history_crmecoup
-- IA-21: upsert onConflict sem UNIQUE causava erro 42P10 silenciosamente engolido
-- Design: 1 row por conversation_id (ou contact_id), messages_json acumula turnos
-- =============================================================================

BEGIN;

-- Dedup preventivo antes de criar índices únicos
-- Remove duplicatas mantendo o registro com id maior (mais recente)
DELETE FROM ai_conversation_history_crmecoup a
USING ai_conversation_history_crmecoup b
WHERE a.id < b.id
  AND a.conversation_id IS NOT DISTINCT FROM b.conversation_id
  AND a.conversation_id IS NOT NULL;

DELETE FROM ai_conversation_history_crmecoup a
USING ai_conversation_history_crmecoup b
WHERE a.id < b.id
  AND a.conversation_id IS NULL
  AND b.conversation_id IS NULL
  AND a.contact_id IS NOT DISTINCT FROM b.contact_id
  AND a.contact_id IS NOT NULL;

-- Índice único parcial por conversation_id (quando não nulo)
CREATE UNIQUE INDEX IF NOT EXISTS ai_history_conversation_unique
  ON ai_conversation_history_crmecoup (conversation_id)
  WHERE conversation_id IS NOT NULL;

-- Índice único parcial por contact_id (quando não nulo e sem conversation_id)
CREATE UNIQUE INDEX IF NOT EXISTS ai_history_contact_unique
  ON ai_conversation_history_crmecoup (contact_id)
  WHERE contact_id IS NOT NULL AND conversation_id IS NULL;

COMMENT ON INDEX ai_history_conversation_unique IS
  'Garante 1 row por conversation. Suporta upsert onConflict conversation_id. Fase 68-05 IA-21.';

COMMENT ON INDEX ai_history_contact_unique IS
  'Garante 1 row por contact (sem conversation). Suporta upsert onConflict contact_id. Fase 68-05 IA-21.';

COMMIT;
