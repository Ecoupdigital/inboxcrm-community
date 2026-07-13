-- Migration: 20260613150002_check_rpcs_for_proof
-- Criado em: 2026-06-12
-- Razão: RPC helpers não-destrutivos para re-execução do 68-proof-lote1.mjs:
--   - check_pipeline_unique_default: verifica índice/trigger/contagem via catálogo
--   Ambas são SECURITY DEFINER para leitura de pg_indexes / pg_trigger (inacessíveis
--   ao anon/authenticated diretamente). Não modificam dados.

CREATE OR REPLACE FUNCTION check_pipeline_unique_default(org_id_param uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_index_exists      boolean;
  v_index_def         text;
  v_defaults_count    integer;
  v_trigger_exists    boolean;
BEGIN
  -- Verificar índice no catálogo (não-destrutivo)
  SELECT EXISTS(
    SELECT 1 FROM pg_indexes
    WHERE tablename = 'pipelines_crmecoup'
      AND indexname  = 'pipelines_one_default_per_org'
  ) INTO v_index_exists;

  -- Buscar definição do índice
  SELECT indexdef INTO v_index_def
  FROM pg_indexes
  WHERE tablename = 'pipelines_crmecoup'
    AND indexname  = 'pipelines_one_default_per_org';

  -- Contar pipelines default na org
  SELECT COUNT(*) INTO v_defaults_count
  FROM pipelines_crmecoup
  WHERE org_id = org_id_param AND is_default = true;

  -- Verificar trigger no catálogo
  SELECT EXISTS(
    SELECT 1 FROM pg_trigger
    WHERE tgname   = 'trg_pipeline_single_default'
      AND tgrelid  = 'pipelines_crmecoup'::regclass
  ) INTO v_trigger_exists;

  RETURN jsonb_build_object(
    'index_exists',       v_index_exists,
    'index_def',          COALESCE(v_index_def, ''),
    'defaults_count',     v_defaults_count,
    'trigger_exists',     v_trigger_exists,
    'exactly_one_default', v_defaults_count = 1
  );
END;
$$;

GRANT EXECUTE ON FUNCTION check_pipeline_unique_default(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION check_pipeline_unique_default(uuid) TO authenticated;

COMMENT ON FUNCTION check_pipeline_unique_default(uuid) IS
  'Verifica via catálogo (pg_indexes, pg_trigger) se o índice pipelines_one_default_per_org '
  'e o trigger trg_pipeline_single_default estão ativos, e conta pipelines default da org. '
  'Não-destrutivo — não modifica dados. Usado pelo 68-proof-lote1.mjs assert 7a.';
