-- ============================================================================
-- Fix: trigger log_campaign_created() quebrado em prod
-- ============================================================================
-- Descoberto durante a Fase 21 (pen test 2026-04-17). A função lê
-- `channels_crmecoup.name` mas essa coluna não existe — o nome do canal
-- está em `config_json->>'instance_name'`. Resultado: INSERT em
-- campaigns_crmecoup falhava silenciosamente; UI mostrava "Criar" sem
-- feedback (fix de UX aplicado em 2026-04-16, mas aqui está a causa raiz).
--
-- Correções:
--   1. Ler nome do canal via `config_json->>'instance_name'` (correto)
--   2. Envolver em BEGIN/EXCEPTION — log NUNCA deve bloquear INSERT real
--      de campanha (trigger é cosmético, não crítico)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.log_campaign_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_channel_name TEXT;
BEGIN
  -- Envelope defensivo: trigger de log NUNCA bloqueia criação da campanha.
  -- Se qualquer coisa falhar aqui, loga warning e deixa o INSERT principal seguir.
  BEGIN
    -- Nome do canal fica em config_json->>'instance_name' (não coluna `name` — que não existe)
    SELECT COALESCE(
      config_json->>'instance_name',
      config_json->>'name',
      'canal ' || LEFT(id::text, 8)
    )
    INTO v_channel_name
    FROM channels_crmecoup
    WHERE id = NEW.channel_id;

    INSERT INTO activities_crmecoup (org_id, type, payload_json)
    VALUES (
      NEW.org_id,
      'campaign',
      jsonb_build_object(
        'title', 'Campanha "' || NEW.name || '" criada',
        'description', 'Nova campanha criada no canal ' || COALESCE(v_channel_name, 'desconhecido'),
        'campaign_id', NEW.id,
        'campaign_name', NEW.name,
        'channel_name', v_channel_name,
        'status', NEW.status,
        'scheduled_at', NEW.scheduled_at
      )
    );
  EXCEPTION WHEN OTHERS THEN
    -- Log do erro sem bloquear. campanha continua sendo criada.
    RAISE WARNING 'log_campaign_created trigger falhou: % (campanha % criada mesmo assim)',
                  SQLERRM, NEW.id;
  END;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.log_campaign_created() IS
  'Cria activity de log quando campanha é inserida. Defensivo: nunca bloqueia INSERT da campanha mesmo se falhar. Fix: 2026-04-17 — lia channels_crmecoup.name que não existe.';
