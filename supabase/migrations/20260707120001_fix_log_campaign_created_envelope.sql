-- Fase 99 D7a: log_campaign_created perdeu o envelope defensivo BEGIN/EXCEPTION.
-- 20260417150000 introduziu o envelope (log nunca bloqueia INSERT da campanha).
-- 20260513120002 (fase 38) recriou a função com label provider/type (melhor,
-- funciona pra qualquer channel.type incl. whatsapp_cloud) mas REMOVEU o
-- envelope defensivo — qualquer erro no log hoje derruba o INSERT da campanha
-- inteiro. Esta migration faz o MERGE das duas: mantém o label provider/type
-- E restaura o envelope BEGIN/EXCEPTION.

CREATE OR REPLACE FUNCTION public.log_campaign_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_channel_name TEXT;
BEGIN
  BEGIN
    SELECT COALESCE(provider, type, 'desconhecido')
           || CASE
                WHEN provider IS NOT NULL AND type IS NOT NULL AND type <> provider
                  THEN ' (' || type || ')'
                ELSE ''
              END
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
    RAISE WARNING 'log_campaign_created trigger falhou: % (campanha % criada mesmo assim)',
                  SQLERRM, NEW.id;
  END;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.log_campaign_created() IS
  'Cria activity de log quando campanha é inserida. Label via provider/type (channels.name não existe). Envelope BEGIN/EXCEPTION defensivo restaurado (Fase 99 D7a — 20260513120002 tinha removido; nunca bloqueia o INSERT da campanha).';
