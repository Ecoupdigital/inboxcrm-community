-- Fase 107 Onda 3a: gatilho de automação `deal_outcome` (negócio ganho/perdido).
--
-- Tanto o executor (`set_deal_outcome`, automation-executor/index.ts:4198-4203) quanto o
-- frontend (`useDeals.ts:184-194`, setDealOutcomeMutation) SEMPRE incluem `outcome` na lista
-- SET do UPDATE (junto com `closed_at`/`loss_reason_id`), mesmo quando o valor não muda. Um
-- trigger `AFTER UPDATE OF outcome` dispara sempre que a coluna aparece no SET, então a função
-- precisa do guard duplo: `OLD.outcome IS DISTINCT FROM NEW.outcome` (ignora no-op, ex.: re-salvar
-- "ganho" num deal já ganho) E `NEW.outcome IN ('won','lost')` (ignora reabertura -> 'open': o
-- gatilho se chama "negócio ganho/perdido", reabrir não é um desfecho; o Select da UI, plano
-- 107-03b, oferece won/lost/qualquer, e "qualquer" nunca deveria casar com reabertura).
--
-- Molde da função/trigger: 20250118000007_fix_deal_stage_trigger.sql (mesmo padrão do trigger de
-- stage: SECURITY DEFINER, lookups por SELECT INTO, PERFORM trigger_automation, DROP+CREATE
-- idempotente). Molde do POST-CHECK: 20260702000000_fase85_onda1_disparo_correto.sql (lição do
-- disparo duplo da Fase 85: sempre contar pg_trigger depois de criar).
--
-- Idempotente: CREATE OR REPLACE preserva GRANTs; DROP TRIGGER IF EXISTS + CREATE TRIGGER.

-- =====================================================================
-- (1) Função + trigger: novo gatilho `deal_outcome`
-- =====================================================================
CREATE OR REPLACE FUNCTION trigger_automation_on_deal_outcome_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_loss_reason_name TEXT;
BEGIN
  -- Guard semantico: o SET sempre inclui outcome (executor e frontend), entao o trigger
  -- dispara ate em no-op. So prossegue se o valor MUDOU e o novo valor e desfecho real.
  -- Reabertura (-> 'open') NAO dispara: o gatilho e "negocio ganho/perdido".
  IF OLD.outcome IS DISTINCT FROM NEW.outcome AND NEW.outcome IN ('won', 'lost') THEN
    IF NEW.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact FROM contacts_crmecoup WHERE id = NEW.contact_id;
    END IF;

    IF NEW.loss_reason_id IS NOT NULL THEN
      SELECT name INTO v_loss_reason_name FROM loss_reasons_crmecoup WHERE id = NEW.loss_reason_id;
    END IF;

    -- context.contact populado e OBRIGATORIO: e o que faz o frequency cap do executor
    -- funcionar (index.ts:280 le context?.contact?.id).
    PERFORM trigger_automation(
      'deal_outcome',
      NEW.org_id,
      jsonb_build_object(
        'deal_id', NEW.id,
        'outcome', NEW.outcome,
        'old_outcome', OLD.outcome,
        'loss_reason_id', NEW.loss_reason_id,
        'loss_reason_name', v_loss_reason_name,
        'closed_at', NEW.closed_at,
        'pipeline_id', NEW.pipeline_id,
        'stage_id', NEW.stage_id,
        'timestamp', NOW()
      ),
      jsonb_build_object(
        'deal', row_to_json(NEW),
        'contact', row_to_json(v_contact)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS automation_trigger_deal_outcome ON public.deals_crmecoup;
CREATE TRIGGER automation_trigger_deal_outcome
  AFTER UPDATE OF outcome ON public.deals_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_deal_outcome_change();

-- =====================================================================
-- (2) Matcher: re-CREATE completo (versao vigente 20260702010000) + branch deal_outcome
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
    v_dir     := COALESCE(NULLIF(p_config->>'direction', ''), 'in');
    v_msg_dir := COALESCE(p_trigger_data->>'direction', 'in');

    IF v_dir <> 'both' AND v_dir <> v_msg_dir THEN
      RETURN false;
    END IF;

    v_channel := NULLIF(p_config->>'channel', '');
    IF v_channel IS NOT NULL
       AND lower(v_channel) <> lower(COALESCE(p_trigger_data->>'channel_type', ''))
    THEN
      RETURN false;
    END IF;

    RETURN true;

  ELSIF p_trigger_type = 'deal_stage_change' THEN
    -- Fase 85 Onda 3: '' e '__all__' (sentinela da UI) = sem filtro.
    IF NULLIF(NULLIF(p_config->>'pipeline_id', ''), '__all__') IS NOT NULL
       AND p_config->>'pipeline_id' <> COALESCE(p_trigger_data->>'pipeline_id', '')
    THEN RETURN false; END IF;

    IF NULLIF(NULLIF(p_config->>'from_stage', ''), '__all__') IS NOT NULL
       AND p_config->>'from_stage' <> COALESCE(p_trigger_data->>'old_stage', '')
    THEN RETURN false; END IF;

    IF NULLIF(NULLIF(p_config->>'to_stage', ''), '__all__') IS NOT NULL
       AND p_config->>'to_stage' <> COALESCE(p_trigger_data->>'new_stage', '')
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'deal_outcome' THEN
    -- Fase 107 O3a: filtros opcionais de desfecho e pipeline.
    -- '' e '__all__' (sentinela da UI) = sem filtro (padrao Fase 85 Onda 3).
    IF NULLIF(NULLIF(p_config->>'outcome', ''), '__all__') IS NOT NULL
       AND p_config->>'outcome' <> COALESCE(p_trigger_data->>'outcome', '')
    THEN RETURN false; END IF;

    IF NULLIF(NULLIF(p_config->>'pipeline_id', ''), '__all__') IS NOT NULL
       AND p_config->>'pipeline_id' <> COALESCE(p_trigger_data->>'pipeline_id', '')
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'tag_added' THEN
    IF NULLIF(p_config->>'tag_name', '') IS NOT NULL
       AND lower(p_config->>'tag_name') <> lower(COALESCE(p_trigger_data->>'tag_name', ''))
    THEN RETURN false; END IF;

    RETURN true;

  ELSIF p_trigger_type = 'webhook' THEN
    -- Onda 1: cada endpoint dispara só a automação do seu webhook_id.
    IF NULLIF(p_config->>'webhook_id', '') IS NULL THEN
      RETURN false;
    END IF;
    IF p_config->>'webhook_id' <> COALESCE(p_trigger_data->>'webhook_id', '') THEN
      RETURN false;
    END IF;

    RETURN true;

  END IF;

  -- Demais tipos (new_contact, deal_created, scheduled, manual): sem filtro aqui.
  RETURN true;
END;
$function$;

-- =====================================================================
-- (3) POST-CHECK: asserts do branch novo + contagens pg_trigger + reasserts de regressao
-- =====================================================================
DO $$
DECLARE
  v_outcome_triggers int;
  v_stage_triggers int;
BEGIN
  IF NOT automation_trigger_matches('deal_outcome', '{}'::jsonb, '{"outcome":"won"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: deal_outcome sem filtro deveria disparar';
  END IF;
  IF NOT automation_trigger_matches('deal_outcome', '{"outcome":"","pipeline_id":"__all__"}'::jsonb, '{"outcome":"lost","pipeline_id":"11111111-1111-1111-1111-111111111111"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: sentinelas vazia/__all__ deveriam ser sem-filtro';
  END IF;
  IF NOT automation_trigger_matches('deal_outcome', '{"outcome":"won"}'::jsonb, '{"outcome":"won"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: outcome won = won deveria disparar';
  END IF;
  IF automation_trigger_matches('deal_outcome', '{"outcome":"won"}'::jsonb, '{"outcome":"lost"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: outcome won vs lost deveria bloquear';
  END IF;
  IF automation_trigger_matches('deal_outcome', '{"pipeline_id":"11111111-1111-1111-1111-111111111111"}'::jsonb, '{"outcome":"won","pipeline_id":"22222222-2222-2222-2222-222222222222"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: pipeline mismatch deveria bloquear';
  END IF;
  -- Reasserts de regressao (Fase 85 Ondas 1/3):
  IF automation_trigger_matches('webhook', '{"webhook_id":"a"}'::jsonb, '{"webhook_id":"b"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: webhook mismatch deveria bloquear (regressao Onda 1)';
  END IF;
  IF NOT automation_trigger_matches('deal_stage_change', '{"pipeline_id":"__all__","to_stage":"__all__"}'::jsonb, '{"pipeline_id":"11111111-1111-1111-1111-111111111111","new_stage":"22222222-2222-2222-2222-222222222222"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: deal_stage __all__ deveria ser sem-filtro (regressao Onda 3)';
  END IF;
  IF automation_trigger_matches('deal_stage_change', '{"to_stage":"22222222-2222-2222-2222-222222222222"}'::jsonb, '{"new_stage":"33333333-3333-3333-3333-333333333333"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: to_stage mismatch deveria bloquear (regressao Onda 3)';
  END IF;
  SELECT count(*) INTO v_outcome_triggers
  FROM pg_trigger
  WHERE tgrelid = 'public.deals_crmecoup'::regclass
    AND NOT tgisinternal
    AND tgfoid = 'public.trigger_automation_on_deal_outcome_change'::regproc;
  IF v_outcome_triggers <> 1 THEN
    RAISE EXCEPTION 'Post-check FALHOU: esperado 1 trigger deal_outcome, achou %', v_outcome_triggers;
  END IF;
  SELECT count(*) INTO v_stage_triggers
  FROM pg_trigger
  WHERE tgrelid = 'public.deals_crmecoup'::regclass
    AND NOT tgisinternal
    AND tgfoid = 'public.trigger_automation_on_deal_stage_change'::regproc;
  IF v_stage_triggers <> 1 THEN
    RAISE EXCEPTION 'Post-check FALHOU: esperado 1 trigger deal_stage_change, achou %', v_stage_triggers;
  END IF;
  RAISE NOTICE 'Fase 107 O3a OK: trigger deal_outcome unico, matcher com branch novo, regressoes intactas';
END $$;
