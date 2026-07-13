-- =============================================================================
-- Fix descoberto durante teste E2E fase 48: trigger log_ai_tools_change falha
-- em DELETE porque FK ai_tools_change_log_crmecoup.tool_id REFERENCES
-- ai_tools_crmecoup(id) eh checada DEPOIS do DELETE da row pai.
--
-- O FK ja tem ON DELETE SET NULL, entao gravar tool_id=NULL no audit log
-- diretamente no INSERT do DELETE evita o conflito sem perder informacao
-- (tool_name continua presente).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION log_ai_tools_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (NEW.id, NEW.name, auth.uid(), 'insert', NULL, to_jsonb(NEW));
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD IS DISTINCT FROM NEW AND (
      OLD.name IS DISTINCT FROM NEW.name OR
      OLD.description IS DISTINCT FROM NEW.description OR
      OLD.parameters_schema IS DISTINCT FROM NEW.parameters_schema OR
      OLD.is_active IS DISTINCT FROM NEW.is_active OR
      OLD.category IS DISTINCT FROM NEW.category OR
      OLD.org_id IS DISTINCT FROM NEW.org_id
    ) THEN
      INSERT INTO ai_tools_change_log_crmecoup
        (tool_id, tool_name, changed_by, change_type, old_value, new_value)
      VALUES
        (NEW.id, NEW.name, auth.uid(), 'update', to_jsonb(OLD), to_jsonb(NEW));
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    -- tool_id=NULL no audit log para evitar violacao FK (parent ja sendo deletada).
    -- tool_name preserva identificacao do registro historico.
    INSERT INTO ai_tools_change_log_crmecoup
      (tool_id, tool_name, changed_by, change_type, old_value, new_value)
    VALUES
      (NULL, OLD.name, auth.uid(), 'delete', to_jsonb(OLD), NULL);
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION log_ai_tools_change() IS
  'Trigger SECURITY DEFINER que loga cada mudanca em ai_tools_crmecoup.
   Em DELETE: tool_id=NULL no audit (FK ON DELETE SET NULL ja faria isso mas
   precisaria de defered constraint pra funcionar com AFTER trigger).
   Evita ruido logando UPDATE somente quando colunas relevantes mudam.';

COMMIT;
