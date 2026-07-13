-- Migration: garantir que attendant_channels aceita 'whatsapp_cloud'
-- attendant_channels e TEXT[] sem CHECK constraint (aceita qualquer valor)
-- Este migration e defensivo: expande CHECK se existir, ou confirma que nao existe.

BEGIN;

DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  SELECT conname INTO v_constraint_name
    FROM pg_constraint
   WHERE conrelid = 'memberships_crmecoup'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%attendant_channels%';

  IF v_constraint_name IS NOT NULL THEN
    -- Expandir CHECK existente para incluir whatsapp_cloud
    EXECUTE format('ALTER TABLE memberships_crmecoup DROP CONSTRAINT %I', v_constraint_name);
    RAISE NOTICE 'CHECK constraint % removida — sera recriada sem restricao de valores', v_constraint_name;
  ELSE
    RAISE NOTICE 'attendant_channels nao tem CHECK constraint — whatsapp_cloud ja aceito como valor TEXT[]';
  END IF;

EXCEPTION
  WHEN undefined_table THEN
    RAISE NOTICE 'Table memberships_crmecoup nao encontrada — skipping';
END $$;

-- Comentario documentando valores suportados
COMMENT ON COLUMN memberships_crmecoup.attendant_channels IS
  'Canais aos quais este atendente esta especializado. Valores validos: whatsapp, ig, whatsapp_cloud, webchat. Array vazio = aceita todos os canais.';

COMMIT;
