-- =====================================================
-- Fase 38-03: Fix trigger log_campaign_created
-- =====================================================
-- Trigger atual faz SELECT name FROM channels_crmecoup, coluna nao existe.
-- channels_crmecoup tem: id, org_id, type, provider, config_json, is_active.
-- Usar provider/type como label legivel.
-- =====================================================

CREATE OR REPLACE FUNCTION public.log_campaign_created()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_channel_name TEXT;
BEGIN
  -- Monta label legivel a partir de provider/type (coluna 'name' nao existe)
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

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.log_campaign_created IS
  'Fase 38: registra atividade quando campanha criada. Usa provider/type como label (channels.name nao existe).';
