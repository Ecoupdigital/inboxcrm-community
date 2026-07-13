-- =====================================================
-- Fase 26 Plano 04: Cron real via pg_cron dinamico
--
-- Substitui process_scheduled_automations() (que ignorava cron expression)
-- por jobs pg_cron criados dinamicamente — 1 job por automation scheduled,
-- gerenciado por trigger BD em automations_crmecoup.
--
-- Truths:
--  - Cada automation com trigger_type='scheduled' AND is_active=true
--    tem 1 cron.job pg_cron correspondente.
--  - Trigger BD em automations_crmecoup gerencia lifecycle dos jobs
--    (INSERT/UPDATE/DELETE).
--  - process_scheduled_automations() obsoleta — deletada.
--  - Cron expression respeitada: flow */5 * * * * dispara so nos minutos
--    multiplos de 5.
--  - Edge function automation-cron deletada (nao usada).
-- =====================================================

-- 1. Helper function: schedule_automation_cron
CREATE OR REPLACE FUNCTION schedule_automation_cron(
  p_automation_id uuid, p_cron text
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_job_name text;
  v_job_id bigint;
  v_command text;
BEGIN
  v_job_name := 'automation_' || p_automation_id::text;

  -- Comando: chama trigger_automation com org_id resolvido da propria tabela.
  -- Usamos format() com %L para escape seguro dos uuids literais.
  v_command := format(
    'SELECT trigger_automation(''scheduled'', org_id, ' ||
    'jsonb_build_object(''automation_id'', %L::uuid, ''scheduled_time'', NOW()), ' ||
    '''{}''::jsonb) FROM automations_crmecoup WHERE id = %L::uuid',
    p_automation_id, p_automation_id
  );

  -- Remove job anterior se existir (evita duplicacao em UPDATE)
  PERFORM cron.unschedule(v_job_name) WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = v_job_name
  );

  -- Schedule novo
  v_job_id := cron.schedule(v_job_name, p_cron, v_command);
  RETURN v_job_id;
END;
$$;

-- 2. Helper: unschedule_automation_cron
CREATE OR REPLACE FUNCTION unschedule_automation_cron(p_automation_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  PERFORM cron.unschedule('automation_' || p_automation_id::text)
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'automation_' || p_automation_id::text);
END;
$$;

-- 3. Trigger BD: gerencia lifecycle dos jobs
CREATE OR REPLACE FUNCTION manage_automation_cron_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_cron text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM unschedule_automation_cron(OLD.id);
    RETURN OLD;
  END IF;

  -- INSERT or UPDATE
  IF NEW.trigger_type = 'scheduled' AND NEW.is_active = true THEN
    v_cron := NEW.trigger_config->>'cron_expression';
    IF v_cron IS NULL OR v_cron = '' THEN
      RAISE WARNING 'automation % is scheduled but has no cron_expression', NEW.id;
      RETURN NEW;
    END IF;

    -- Wrap em begin/exception para nao derrubar o INSERT/UPDATE
    -- se cron expression for invalida.
    BEGIN
      PERFORM schedule_automation_cron(NEW.id, v_cron);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'failed to schedule cron for automation % (cron=%): %',
        NEW.id, v_cron, SQLERRM;
    END;
  ELSE
    -- desativada ou trigger_type mudou
    PERFORM unschedule_automation_cron(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS automation_cron_lifecycle ON automations_crmecoup;

CREATE TRIGGER automation_cron_lifecycle
AFTER INSERT OR UPDATE OF trigger_type, trigger_config, is_active OR DELETE
ON automations_crmecoup
FOR EACH ROW
EXECUTE FUNCTION manage_automation_cron_lifecycle();

-- 4. Migrar automations existentes: criar cron.job para cada scheduled ativa
DO $$
DECLARE
  v_auto RECORD;
BEGIN
  FOR v_auto IN
    SELECT id, trigger_config FROM automations_crmecoup
    WHERE trigger_type = 'scheduled' AND is_active = true
  LOOP
    IF v_auto.trigger_config->>'cron_expression' IS NOT NULL
       AND v_auto.trigger_config->>'cron_expression' <> '' THEN
      BEGIN
        PERFORM schedule_automation_cron(
          v_auto.id,
          v_auto.trigger_config->>'cron_expression'
        );
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'failed to migrate automation % to dynamic cron: %',
          v_auto.id, SQLERRM;
      END;
    END IF;
  END LOOP;
END $$;

-- 5. Limpar antigo job global e funcao obsoleta
SELECT cron.unschedule('process-scheduled-automations')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-scheduled-automations');

DROP FUNCTION IF EXISTS process_scheduled_automations() CASCADE;

-- =====================================================
-- Rollback (manual):
--
-- DROP TRIGGER IF EXISTS automation_cron_lifecycle ON automations_crmecoup;
-- DROP FUNCTION IF EXISTS manage_automation_cron_lifecycle() CASCADE;
-- DROP FUNCTION IF EXISTS schedule_automation_cron(uuid, text) CASCADE;
-- DROP FUNCTION IF EXISTS unschedule_automation_cron(uuid) CASCADE;
-- -- Restaurar process_scheduled_automations e job antigo via migration 20250118000005
-- =====================================================
