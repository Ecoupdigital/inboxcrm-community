-- =====================================================
-- FIX: Corrigir trigger de mudança de stage
-- O trigger estava usando OLD.stage mas a coluna é stage_id
-- =====================================================

CREATE OR REPLACE FUNCTION trigger_automation_on_deal_stage_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_contact RECORD;
  v_old_stage RECORD;
  v_new_stage RECORD;
  v_pipeline RECORD;
BEGIN
  -- Apenas se o stage mudou
  IF OLD.stage_id IS DISTINCT FROM NEW.stage_id THEN
    -- Buscar contato se existir
    IF NEW.contact_id IS NOT NULL THEN
      SELECT * INTO v_contact
      FROM contacts_crmecoup
      WHERE id = NEW.contact_id;
    END IF;

    -- Buscar informações do stage antigo
    IF OLD.stage_id IS NOT NULL THEN
      SELECT * INTO v_old_stage
      FROM stages_crmecoup
      WHERE id = OLD.stage_id;
    END IF;

    -- Buscar informações do novo stage
    IF NEW.stage_id IS NOT NULL THEN
      SELECT * INTO v_new_stage
      FROM stages_crmecoup
      WHERE id = NEW.stage_id;
    END IF;

    -- Buscar informações do pipeline
    IF NEW.pipeline_id IS NOT NULL THEN
      SELECT * INTO v_pipeline
      FROM pipelines_crmecoup
      WHERE id = NEW.pipeline_id;
    END IF;

    -- Disparar automações
    PERFORM trigger_automation(
      'deal_stage_change',
      NEW.org_id,
      jsonb_build_object(
        'deal_id', NEW.id,
        'old_stage', OLD.stage_id,
        'new_stage', NEW.stage_id,
        'old_stage_name', v_old_stage.name,
        'new_stage_name', v_new_stage.name,
        'pipeline_id', NEW.pipeline_id,
        'pipeline_name', v_pipeline.name,
        'timestamp', NOW()
      ),
      jsonb_build_object(
        'deal', row_to_json(NEW),
        'contact', row_to_json(v_contact),
        'old_stage', row_to_json(v_old_stage),
        'new_stage', row_to_json(v_new_stage),
        'pipeline', row_to_json(v_pipeline)
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

-- Recriar o trigger
DROP TRIGGER IF EXISTS automation_trigger_deal_stage_change ON deals_crmecoup;
CREATE TRIGGER automation_trigger_deal_stage_change
  AFTER UPDATE ON deals_crmecoup
  FOR EACH ROW
  EXECUTE FUNCTION trigger_automation_on_deal_stage_change();
