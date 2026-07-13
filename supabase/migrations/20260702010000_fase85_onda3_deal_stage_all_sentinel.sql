-- Fase 85 Onda 3: matcher trata a sentinela '__all__' do deal_stage_change como "sem filtro".
--
-- O form salvava '__all__' quando o usuário escolhia "Todos os pipelines"/"Qualquer estágio".
-- Pós-Onda 1 o matcher compara pipeline_id/from_stage/to_stage com o UUID do evento, então
-- '__all__' <> UUID real → a automação NUNCA disparava. O form já foi corrigido (não persiste mais
-- '__all__'), mas automações JÁ salvas continuariam mortas. Aqui o matcher passa a ignorar '' E
-- '__all__' (= sem filtro), curando o legado sem migração de dados.
--
-- Reaplica a versão da Onda 1 (branch webhook por webhook_id + demais tipos) com o único delta no
-- branch deal_stage_change. Idempotente.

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

-- POST-CHECK
DO $$
BEGIN
  -- '__all__' no pipeline não bloqueia (dispara)
  IF NOT automation_trigger_matches(
    'deal_stage_change',
    '{"pipeline_id":"__all__","to_stage":"__all__"}'::jsonb,
    '{"pipeline_id":"11111111-1111-1111-1111-111111111111","new_stage":"22222222-2222-2222-2222-222222222222"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Post-check FALHOU: __all__ deveria ser tratado como sem-filtro (dispara)';
  END IF;
  -- filtro real ainda funciona (mismatch bloqueia)
  IF automation_trigger_matches(
    'deal_stage_change',
    '{"to_stage":"22222222-2222-2222-2222-222222222222"}'::jsonb,
    '{"new_stage":"33333333-3333-3333-3333-333333333333"}'::jsonb
  ) THEN
    RAISE EXCEPTION 'Post-check FALHOU: to_stage real com mismatch deveria bloquear';
  END IF;
  -- webhook (Onda 1) preservado
  IF automation_trigger_matches('webhook', '{"webhook_id":"a"}'::jsonb, '{"webhook_id":"b"}'::jsonb) THEN
    RAISE EXCEPTION 'Post-check FALHOU: webhook mismatch deveria bloquear (regressão da Onda 1)';
  END IF;
  RAISE NOTICE 'Fase 85 Onda 3 OK: __all__ tratado como sem-filtro, filtros reais e webhook intactos';
END $$;
