-- Fase 65-02 (IA-14/IA-18): tirar do catalogo as tools que mentem ou sempre falham.
-- check_availability/schedule_meeting/cancel_meeting: retornavam dados INVENTADOS pra IA
--   (slots hardcoded, meeting_id aleatorio). Sem sistema de agenda: desativar ate existir.
-- schedule_message: seedada ativa sem handler no executor (sempre 'Tool nao implementada').
-- Reativar = UPDATE is_active=true quando houver implementacao real.
UPDATE ai_tools_crmecoup
SET is_active = false, updated_at = now()
WHERE org_id IS NULL
  AND name IN ('check_availability', 'schedule_meeting', 'cancel_meeting', 'schedule_message');

-- create_task e list_tasks PERMANECEM ativas: implementadas neste plano contra tasks_crmecoup.
