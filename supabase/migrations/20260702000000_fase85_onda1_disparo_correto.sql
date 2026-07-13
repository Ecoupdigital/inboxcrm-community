-- Fase 85 Onda 1: corrige o DISPARO das automações (dispara pra automação/hora errada, ou em dobro).
--
-- Três bugs de disparo confirmados na auditoria (85-FINDINGS.md):
--
-- (1) WEBHOOK fan-out: trigger_automation_webhook resolve UMA automação pelo webhook_id, mas
--     delega pro dispatcher genérico trigger_automation('webhook', org, ...), que faz loop em
--     TODAS as automações webhook ativas da org. O matcher automation_trigger_matches retornava
--     `true` incondicional pra 'webhook' → um POST no endpoint de A executava A E B, com B recebendo
--     o payload de A e disparando envios reais. Agravante: o secret de B nunca é validado (a edge só
--     confere o secret do nó de A). Correção: o matcher passa a comparar webhook_id (que já vem no
--     trigger_data). Automação webhook sem webhook_id configurado não casa com nada.
--
-- (2) SCHEDULED fan-out: o cron de cada automação agendada chama
--     trigger_automation('scheduled', org, jsonb_build_object('automation_id', X, ...)). O dispatcher
--     ignorava o automation_id e rodava TODAS as scheduled ativas da org → cada tick de qualquer cron
--     executava as N agendadas (N² execuções, envios fora de hora). Correção: guard no dispatcher —
--     pra 'scheduled', quando o trigger_data traz automation_id, só a automação correspondente roda.
--
-- (3) DEAL_STAGE_CHANGE em dobro: dois triggers AFTER UPDATE em deals_crmecoup chamam a MESMA função
--     trigger_automation_on_deal_stage_change (automation_trigger_deal_stage_change, canônico do fix
--     20250118000007; e deals_stage_change_trigger, leftover de 20250108000003 nunca dropado) → cada
--     mudança de stage despacha a automação duas vezes. Correção: dropar o leftover.
--
-- Idempotente. CREATE OR REPLACE preserva GRANTs (service_role) e SET search_path é re-declarado.

-- =====================================================================
-- (1) Matcher: filtro de webhook_id
-- =====================================================================
CREATE OR REPLACE FUNCTION public.automation_trigger_matches(
  p_trigger_type text,
  p_config jsonb,
  p_trigger_data jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $function$
DECLARE
  v_dir      text;
  v_msg_dir  text;
  v_channel  text;
BEGIN
  IF p_trigger_type = 'new_message' THEN
    -- Default historico: automacao sem direction so dispara inbound.
    v_dir     := COALESCE(NULLIF(p_config->>'direction', ''), 'in');
    v_msg_dir := COALESCE(p_trigger_data->>'direction', 'in');

    -- 'both' aceita qualquer direcao; caso contrario precisa igualar.
    IF v_dir <> 'both' AND v_dir <> v_msg_dir THEN
      RETURN false;
    END IF;

    -- Filtro de canal (opcional): TYPE do canal, case-insensitive.
    v_channel := NULLIF(p_config->>'channel', '');
    IF v_channel IS NOT NULL
       AND lower(v_channel) <> lower(COALESCE(p_trigger_data->>'channel_type', ''))
    THEN
      RETURN false;
    END IF;

    RETURN true;

  ELSIF p_trigger_type = 'deal_stage_change' THEN
    -- pipeline_id, from_stage (= old_stage), to_stage (= new_stage): UUIDs como texto.
    IF NULLIF(p_config->>'pipeline_id', '') IS NOT NULL
       AND p_config->>'pipeline_id' <> COALESCE(p_trigger_data->>'pipeline_id', '')
    THEN RETURN false; END IF;

    IF NULLIF(p_config->>'from_stage', '') IS NOT NULL
       AND p_config->>'from_stage' <> COALESCE(p_trigger_data->>'old_stage', '')
    THEN RETURN false; END IF;

    IF NULLIF(p_config->>'to_stage', '') IS NOT NULL
       AND p_config->>'to_stage' <> COALESCE(p_trigger_data->>'new_stage', '')
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'tag_added' THEN
    -- tag_name: case-insensitive.
    IF NULLIF(p_config->>'tag_name', '') IS NOT NULL
       AND lower(p_config->>'tag_name') <> lower(COALESCE(p_trigger_data->>'tag_name', ''))
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'webhook' THEN
    -- Fase 85 Onda 1: cada endpoint dispara SÓ a automação do seu webhook_id.
    -- Sem isso, o dispatcher (loop por org+tipo) roda TODAS as automações webhook da org.
    -- Automação sem webhook_id configurado (rascunho) não casa com nenhum evento.
    IF NULLIF(p_config->>'webhook_id', '') IS NULL THEN
      RETURN false;
    END IF;
    IF p_config->>'webhook_id' <> COALESCE(p_trigger_data->>'webhook_id', '') THEN
      RETURN false;
    END IF;

    RETURN true;

  END IF;

  -- Demais tipos (new_contact, deal_created, scheduled, manual): sem filtro aqui.
  -- (scheduled é filtrado por automation_id no dispatcher trigger_automation.)
  RETURN true;
END;
$function$;

-- =====================================================================
-- (2) Dispatcher: guard de automation_id para scheduled
-- =====================================================================
CREATE OR REPLACE FUNCTION public.trigger_automation(
  p_trigger_type text,
  p_org_id uuid,
  p_trigger_data jsonb,
  p_context jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE(automation_id uuid, execution_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_automation  RECORD;
  v_execution_id uuid;
BEGIN
  RAISE NOTICE '[trigger_automation] Trigger type: %, Org: %', p_trigger_type, p_org_id;

  FOR v_automation IN
    SELECT id, name, trigger_config
    FROM automations_crmecoup
    WHERE org_id        = p_org_id
      AND trigger_type  = p_trigger_type
      AND is_active     = true
  LOOP
    -- Fase 85 Onda 1: 'scheduled' é per-automação — o cron dinâmico passa o automation_id
    -- no trigger_data. Sem este guard, cada tick de UM cron dispara TODAS as scheduled da org.
    -- Só filtra quando o automation_id vem preenchido (defensivo p/ outros callers).
    IF p_trigger_type = 'scheduled'
       AND NULLIF(p_trigger_data->>'automation_id', '') IS NOT NULL
       AND v_automation.id::text <> (p_trigger_data->>'automation_id')
    THEN
      CONTINUE;
    END IF;

    -- ONDA3 AUT-07/15: so dispara se trigger_config corresponde ao evento.
    IF NOT automation_trigger_matches(p_trigger_type, v_automation.trigger_config, p_trigger_data) THEN
      RAISE NOTICE '[trigger_automation] Skipped automation % (%) - trigger_config mismatch',
        v_automation.id, v_automation.name;
      CONTINUE;
    END IF;

    RAISE NOTICE '[trigger_automation] Found automation: % (%)', v_automation.id, v_automation.name;

    v_execution_id := execute_automation_immediately(
      v_automation.id,
      p_org_id,
      p_trigger_data,
      p_context
    );

    automation_id := v_automation.id;
    execution_id  := v_execution_id;
    RETURN NEXT;
  END LOOP;
END;
$function$;

-- =====================================================================
-- (3) Deal: dropar o trigger duplicado (leftover de 20250108000003)
-- =====================================================================
DROP TRIGGER IF EXISTS deals_stage_change_trigger ON public.deals_crmecoup;

-- =====================================================================
-- POST-CHECK
-- =====================================================================
DO $$
DECLARE
  v_deal_triggers int;
BEGIN
  -- webhook: mismatch -> false, match -> true
  IF automation_trigger_matches('webhook', '{"webhook_id":"a"}'::jsonb, '{"webhook_id":"b"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: matcher webhook mismatch deveria ser false';
  END IF;
  IF NOT automation_trigger_matches('webhook', '{"webhook_id":"a"}'::jsonb, '{"webhook_id":"a"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: matcher webhook match deveria ser true';
  END IF;
  -- webhook sem id configurado nao casa
  IF automation_trigger_matches('webhook', '{}'::jsonb, '{"webhook_id":"a"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: matcher webhook sem webhook_id deveria ser false';
  END IF;
  -- deal: exatamente 1 trigger apontando pra funcao de stage change
  SELECT count(*) INTO v_deal_triggers
  FROM pg_trigger
  WHERE tgrelid = 'public.deals_crmecoup'::regclass
    AND NOT tgisinternal
    AND tgfoid = 'public.trigger_automation_on_deal_stage_change'::regproc;
  IF v_deal_triggers <> 1 THEN
    RAISE EXCEPTION 'Post-check FALHOU: esperado 1 trigger de deal_stage_change, achou %', v_deal_triggers;
  END IF;
  RAISE NOTICE 'Fase 85 Onda 1 OK: webhook filtra por id, scheduled guard no dispatcher, deal trigger unico';
END $$;
