-- =====================================================
-- Fase 70-05 (INBOX-MEL-08): log de eventos brutos do uazapi-webhook + replay
-- Tabela ADITIVA. status received->processed/failed/skipped. failed reprocessavel.
-- Timestamp faixa 20260613180000-189999 (Track C - webhook).
-- =====================================================

CREATE TABLE IF NOT EXISTS public.uazapi_webhook_events_crmecoup (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      text,                       -- provider message.id ou hash do payload (idempotencia)
  org_id        uuid,                       -- resolvido se o canal casou; NULL se nao casou
  channel_id    uuid,
  event_type    text,                       -- normalizedEvent (messages, messagesupdate, presence...)
  raw_payload   jsonb NOT NULL,
  status        text NOT NULL DEFAULT 'received'
                  CHECK (status IN ('received','processed','failed','skipped')),
  error_text    text,
  attempts      integer NOT NULL DEFAULT 0,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);

COMMENT ON TABLE public.uazapi_webhook_events_crmecoup IS
  'Fase 70-05: eventos brutos do uazapi-webhook. status received->processed/failed/skipped. failed reprocessavel via uazapi-webhook-replay.';

-- Idempotencia: mesmo event_id nao duplica (quando event_id nao e null).
CREATE UNIQUE INDEX IF NOT EXISTS uq_webhook_events_event_id
  ON public.uazapi_webhook_events_crmecoup (event_id)
  WHERE event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_webhook_events_status
  ON public.uazapi_webhook_events_crmecoup (status, received_at);

CREATE INDEX IF NOT EXISTS idx_webhook_events_org
  ON public.uazapi_webhook_events_crmecoup (org_id, received_at DESC);

-- RLS: service role bypassa; org ve os seus (read-only).
ALTER TABLE public.uazapi_webhook_events_crmecoup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS webhook_events_org_read ON public.uazapi_webhook_events_crmecoup;
CREATE POLICY webhook_events_org_read ON public.uazapi_webhook_events_crmecoup
  FOR SELECT USING (org_id = public.get_current_org_id());

-- Funcao de retencao: limpa eventos processed > 30 dias (failed ficam indefinidamente).
CREATE OR REPLACE FUNCTION public.cleanup_webhook_events()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM uazapi_webhook_events_crmecoup
   WHERE status = 'processed' AND received_at < now() - interval '30 days';
$$;

COMMENT ON FUNCTION public.cleanup_webhook_events() IS
  'Fase 70-05: limpa eventos de webhook com status=processed mais antigos que 30 dias. failed ficam para auditoria.';

-- Cron de limpeza diaria (4h UTC = 1h BRT)
SELECT cron.schedule(
  'cleanup-webhook-events',
  '0 4 * * *',
  $cmd$
    SELECT public.cleanup_webhook_events();
  $cmd$
);
