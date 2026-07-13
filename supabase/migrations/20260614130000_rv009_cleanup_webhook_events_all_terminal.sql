-- RV-009 (onda 1, follow-up): cleanup_webhook_events só apagava status='processed'.
-- Eventos 'failed'/'abandoned'/'skipped' (terminais) cresciam sem bound. Estes têm valor de
-- debug maior → retenção de 90 dias. 'processed' segue em 30 dias. Status in-flight
-- (pending/processing/qualquer outro) NUNCA são apagados (poderiam estar em replay/retry).
CREATE OR REPLACE FUNCTION public.cleanup_webhook_events()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  DELETE FROM uazapi_webhook_events_crmecoup
   WHERE (status = 'processed' AND received_at < now() - interval '30 days')
      OR (status IN ('failed', 'abandoned', 'skipped') AND received_at < now() - interval '90 days');
$function$;
