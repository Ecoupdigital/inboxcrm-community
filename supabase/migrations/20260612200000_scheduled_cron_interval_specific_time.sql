-- =====================================================
-- Fase 64 Plano 02 Tarefa 1:
-- manage_automation_cron_lifecycle v2
-- Suporte a schedule_type: interval | specific_time | cron
-- Timezone para specific_time (default America/Sao_Paulo = UTC-3 fixo).
--
-- Contexto:
--   - schedule_type='interval': interval_minutes 1-59 -> */N * * * *;
--     multiplo de 60 (60-1380) -> 0 */H * * *
--   - schedule_type='specific_time': HH:MM local no timezone configurado
--     convertido para UTC equivalente -> M H * * *
--     (SP = UTC-3 sem DST desde 2019; conversao exata no momento do schedule)
--   - schedule_type='cron' (ou ausente com cron_expression): passa direto.
--   - Config invalida: faz unschedule (nao deixa job orfao ao editar).
--   - 0 automacoes scheduled em PROD no momento do apply: zero blast radius.
--   - NAO recriar o CREATE TRIGGER (existe desde fase 26).
--
-- Rollback (manual, se necessario):
--   -- Restaurar versao da fase 26 (20260425000000):
--   CREATE OR REPLACE FUNCTION manage_automation_cron_lifecycle()
--   RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$
--   DECLARE v_cron text;
--   BEGIN
--     IF TG_OP = 'DELETE' THEN PERFORM unschedule_automation_cron(OLD.id); RETURN OLD; END IF;
--     IF NEW.trigger_type = 'scheduled' AND NEW.is_active = true THEN
--       v_cron := NEW.trigger_config->>'cron_expression';
--       IF v_cron IS NULL OR v_cron = '' THEN
--         RAISE WARNING 'automation % is scheduled but has no cron_expression', NEW.id;
--         RETURN NEW;
--       END IF;
--       BEGIN PERFORM schedule_automation_cron(NEW.id, v_cron);
--       EXCEPTION WHEN OTHERS THEN
--         RAISE WARNING 'failed to schedule cron for automation % (cron=%): %', NEW.id, v_cron, SQLERRM;
--       END;
--     ELSE PERFORM unschedule_automation_cron(NEW.id); END IF;
--     RETURN NEW;
--   END; $f$;
-- =====================================================

CREATE OR REPLACE FUNCTION manage_automation_cron_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_cron     text;
  v_type     text;
  v_interval int;
  v_time     text;
  v_tz       text;
  v_utc      time;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM unschedule_automation_cron(OLD.id);
    RETURN OLD;
  END IF;

  -- INSERT or UPDATE
  IF NEW.trigger_type = 'scheduled' AND NEW.is_active = true THEN

    -- ONDA3 AUT-06/14: derivar schedule_type com heuristica para configs legadas
    v_type := COALESCE(
      NULLIF(NEW.trigger_config->>'schedule_type', ''),
      CASE
        WHEN COALESCE(NEW.trigger_config->>'interval_minutes', '') <> '' THEN 'interval'
        WHEN COALESCE(NEW.trigger_config->>'specific_time',    '') <> '' THEN 'specific_time'
        ELSE 'cron'
      END
    );

    v_tz := COALESCE(NULLIF(NEW.trigger_config->>'timezone', ''), 'America/Sao_Paulo');

    IF v_type = 'interval' THEN
      v_interval := COALESCE(NULLIF(NEW.trigger_config->>'interval_minutes', '')::int, 0);

      IF v_interval BETWEEN 1 AND 59 THEN
        -- ex: 5 min -> */5 * * * *
        v_cron := format('*/%s * * * *', v_interval);

      ELSIF v_interval >= 60
        AND v_interval % 60 = 0
        AND v_interval / 60 <= 23
      THEN
        -- ex: 120 min -> 0 */2 * * *
        v_cron := format('0 */%s * * *', v_interval / 60);

      ELSE
        RAISE WARNING 'automation %: interval_minutes % invalido (aceito: 1-59 ou multiplo de 60 ate 1380)', NEW.id, v_interval;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;

    ELSIF v_type = 'specific_time' THEN
      v_time := NULLIF(NEW.trigger_config->>'specific_time', '');
      IF v_time IS NULL THEN
        RAISE WARNING 'automation % scheduled specific_time sem horario', NEW.id;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;

      -- Converter HH:MM local no timezone informado para UTC equivalente.
      -- America/Sao_Paulo = UTC-3 fixo (sem DST desde 2019); calculo exato.
      v_utc := ((CURRENT_DATE + v_time::time) AT TIME ZONE v_tz AT TIME ZONE 'UTC')::time;
      v_cron := format('%s %s * * *',
        extract(minute from v_utc)::int,
        extract(hour   from v_utc)::int
      );

    ELSE
      -- Modo 'cron': passa cron_expression direto (contrato do modo avancado;
      -- Decisao: timezone NAO aplicado aqui - usuario fornece UTC cru).
      v_cron := NULLIF(NEW.trigger_config->>'cron_expression', '');
      IF v_cron IS NULL THEN
        RAISE WARNING 'automation % is scheduled but has no cron_expression', NEW.id;
        PERFORM unschedule_automation_cron(NEW.id);
        RETURN NEW;
      END IF;
    END IF;

    -- Tentar agendar; nao derrubar INSERT/UPDATE se cron expression for invalida.
    BEGIN
      PERFORM schedule_automation_cron(NEW.id, v_cron);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'failed to schedule cron for automation % (cron=%): %', NEW.id, v_cron, SQLERRM;
    END;

  ELSE
    -- Desativada, trigger_type mudou ou config invalida: remover job se existir.
    PERFORM unschedule_automation_cron(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

-- Re-rodar lifecycle para automacoes scheduled ativas existentes (idempotente).
-- Em PROD, hoje 0 automacoes scheduled: bloco e no-op mas garante estado correto.
DO $$
DECLARE
  v_auto RECORD;
BEGIN
  FOR v_auto IN
    SELECT id, trigger_config
    FROM automations_crmecoup
    WHERE trigger_type = 'scheduled' AND is_active = true
  LOOP
    -- Aciona o SAME codigo acima simulando um UPDATE (chamada direta):
    -- Nao podemos chamar a trigger function diretamente; usa UPDATE no-op.
    UPDATE automations_crmecoup
    SET trigger_config = v_auto.trigger_config
    WHERE id = v_auto.id;
  END LOOP;
END $$;
