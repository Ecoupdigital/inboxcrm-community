-- Fase 76-08 (webhooks de saída): triggers DB que disparam a edge function dispatch-webhooks
-- via net.http_post quando há webhook ativo para o evento. Reusa o padrão de app_config_internal
-- (service_role_key + supabase_url) já usado por call_automation_executor_simple.
--
-- Eventos: contact.created/updated, deal.created/updated/stage_changed,
--          message.received (só inbound), conversation.created.
-- Curto-circuito: se a org não tem webhook ativo para o evento, NÃO faz http (overhead ~0).

-- Índice parcial para o EXISTS de curto-circuito ser barato em tabelas de alto volume (messages).
CREATE INDEX IF NOT EXISTS idx_org_webhooks_active_lookup
  ON public.org_webhooks_crmecoup (org_id, event)
  WHERE is_active = true;

-- Dispatcher HTTP genérico. SECURITY DEFINER pra ler app_config_internal.
CREATE OR REPLACE FUNCTION public.dispatch_org_webhooks_http(p_org_id uuid, p_event text, p_payload jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net, extensions
AS $$
DECLARE
  v_supabase_url TEXT;
  v_service_role_key TEXT;
BEGIN
  IF p_org_id IS NULL OR p_event IS NULL THEN
    RETURN;
  END IF;

  -- Curto-circuito: nada a fazer se não há webhook ativo pra este evento.
  IF NOT EXISTS (
    SELECT 1 FROM public.org_webhooks_crmecoup
    WHERE org_id = p_org_id AND event = p_event AND is_active = true
  ) THEN
    RETURN;
  END IF;

  SELECT value INTO v_service_role_key FROM app_config_internal WHERE key = 'service_role_key';
  SELECT value INTO v_supabase_url FROM app_config_internal WHERE key = 'supabase_url';
  IF v_supabase_url IS NULL OR v_supabase_url = '' OR v_service_role_key IS NULL OR v_service_role_key = '' THEN
    RAISE WARNING 'dispatch_org_webhooks_http: app_config_internal incompleto';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_supabase_url || '/functions/v1/dispatch-webhooks',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_service_role_key
    ),
    body := jsonb_build_object('org_id', p_org_id, 'event', p_event, 'payload', p_payload)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.dispatch_org_webhooks_http(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_org_webhooks_http(uuid, text, jsonb) TO service_role;

-- ===== Trigger: contacts =====
CREATE OR REPLACE FUNCTION public.tg_webhook_contacts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, net, extensions AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'contact.created',
      jsonb_build_object('id', NEW.id, 'name', NEW.name, 'phone', NEW.phone, 'email', NEW.email));
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'contact.updated',
      jsonb_build_object('id', NEW.id, 'name', NEW.name, 'phone', NEW.phone, 'email', NEW.email));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_webhook_contacts_ins ON public.contacts_crmecoup;
CREATE TRIGGER trg_webhook_contacts_ins AFTER INSERT ON public.contacts_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_contacts();
DROP TRIGGER IF EXISTS trg_webhook_contacts_upd ON public.contacts_crmecoup;
CREATE TRIGGER trg_webhook_contacts_upd AFTER UPDATE ON public.contacts_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_contacts();

-- ===== Trigger: deals =====
CREATE OR REPLACE FUNCTION public.tg_webhook_deals()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, net, extensions AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.created',
      jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'contact_id', NEW.contact_id));
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
      PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.stage_changed',
        jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'previous_stage_id', OLD.stage_id, 'contact_id', NEW.contact_id));
    END IF;
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'deal.updated',
      jsonb_build_object('id', NEW.id, 'title', NEW.title, 'pipeline_id', NEW.pipeline_id, 'stage_id', NEW.stage_id, 'contact_id', NEW.contact_id));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_webhook_deals_ins ON public.deals_crmecoup;
CREATE TRIGGER trg_webhook_deals_ins AFTER INSERT ON public.deals_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_deals();
DROP TRIGGER IF EXISTS trg_webhook_deals_upd ON public.deals_crmecoup;
CREATE TRIGGER trg_webhook_deals_upd AFTER UPDATE ON public.deals_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_deals();

-- ===== Trigger: messages (só inbound) =====
CREATE OR REPLACE FUNCTION public.tg_webhook_messages()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, net, extensions AS $$
BEGIN
  IF NEW.direction = 'inbound' THEN
    PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'message.received',
      jsonb_build_object('conversation_id', NEW.conversation_id, 'contact_id', NEW.contact_id, 'direction', NEW.direction));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_webhook_messages_ins ON public.messages_crmecoup;
CREATE TRIGGER trg_webhook_messages_ins AFTER INSERT ON public.messages_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_messages();

-- ===== Trigger: conversations =====
CREATE OR REPLACE FUNCTION public.tg_webhook_conversations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, net, extensions AS $$
BEGIN
  PERFORM public.dispatch_org_webhooks_http(NEW.org_id, 'conversation.created',
    jsonb_build_object('id', NEW.id, 'contact_id', NEW.contact_id, 'channel_id', NEW.channel_id));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_webhook_conversations_ins ON public.conversations_crmecoup;
CREATE TRIGGER trg_webhook_conversations_ins AFTER INSERT ON public.conversations_crmecoup
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_conversations();
