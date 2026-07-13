-- =============================================================================
-- Fase 46-01: inspect-tools-drift.sql
-- Auditoria comparativa de drift de system tools pre-fase-43 vs versao global
-- atual. Rodar quando backup point-in-time estiver disponivel.
--
-- Pre-requisito: exportar snapshot do backup pre-43 via:
--   \copy (SELECT * FROM ai_tools_crmecoup WHERE is_system_tool=true)
--         TO '/tmp/ai_tools_pre43.csv' CSV HEADER;
-- e disponibilizar o CSV no banco atual via COPY abaixo.
--
-- Uso:
--   psql "$SUPABASE_DB_URL" -f scripts/audit-46/inspect-tools-drift.sql
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabela temporaria com snapshot pre-43 (adaptar colunas se schema diferir)
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE pre43_tools (
  id            uuid,
  org_id        uuid,
  name          text,
  description   text,
  parameters_schema jsonb,
  is_system_tool bool,
  is_active     bool,
  category      text,
  created_at    timestamptz
);

-- Descomentar e ajustar path quando arquivo estiver disponivel:
-- \copy pre43_tools FROM '/tmp/ai_tools_pre43.csv' CSV HEADER;

-- ---------------------------------------------------------------------------
-- 2. Canonico atual (globais, org_id IS NULL)
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE canonical_tools AS
SELECT name, description, parameters_schema, category
FROM ai_tools_crmecoup
WHERE org_id IS NULL AND is_system_tool = true;

-- ---------------------------------------------------------------------------
-- 3. Classificar drift por tool + org
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE drift_inventory AS
SELECT
  p.name                                              AS tool_name,
  p.org_id,
  p.description                                       AS old_desc,
  c.description                                       AS canonical_desc,
  p.parameters_schema                                 AS old_schema,
  c.parameters_schema                                 AS canonical_schema,
  -- cosmetic: so whitespace diferente
  (trim(p.description) = trim(c.description))         AS desc_cosmetic_only,
  -- drift real de descricao
  (p.description IS DISTINCT FROM c.description)      AS desc_drifted,
  -- drift de schema (pode quebrar AI calls)
  (p.parameters_schema::text IS DISTINCT FROM c.parameters_schema::text) AS schema_drifted,
  -- schema-breaking: required[] mudou
  (
    (p.parameters_schema -> 'required') IS DISTINCT FROM
    (c.parameters_schema -> 'required')
  )                                                   AS schema_breaking
FROM pre43_tools p
JOIN canonical_tools c ON c.name = p.name
WHERE p.is_system_tool = true;

-- ---------------------------------------------------------------------------
-- 4. Sumario por tool
-- ---------------------------------------------------------------------------
SELECT
  tool_name,
  count(*)                                              AS total_orgs_pre43,
  count(*) FILTER (WHERE desc_drifted AND NOT desc_cosmetic_only)
                                                        AS semantic_desc_drift_orgs,
  count(*) FILTER (WHERE schema_drifted)               AS schema_drift_orgs,
  count(*) FILTER (WHERE schema_breaking)              AS schema_breaking_orgs,
  CASE
    WHEN count(*) FILTER (WHERE schema_breaking) > 0   THEN 'CRITICO - schema breaking'
    WHEN count(*) FILTER (WHERE schema_drifted) > 0    THEN 'MEDIO - schema diferente'
    WHEN count(*) FILTER (WHERE desc_drifted AND NOT desc_cosmetic_only) > 0
                                                        THEN 'BAIXO - desc semantica diferente'
    ELSE 'OK - sem drift significativo'
  END                                                   AS status
FROM drift_inventory
GROUP BY tool_name
ORDER BY schema_breaking_orgs DESC, schema_drift_orgs DESC, semantic_desc_drift_orgs DESC;

-- ---------------------------------------------------------------------------
-- 5. Detalhes de orgs com drift schema-breaking (para backfill no 46-02)
-- ---------------------------------------------------------------------------
SELECT
  tool_name,
  org_id,
  old_desc,
  canonical_desc,
  old_schema,
  canonical_schema
FROM drift_inventory
WHERE schema_breaking = true
ORDER BY tool_name, org_id;

-- ---------------------------------------------------------------------------
-- 6. Contar tools sem match no canonico (podem ter sido deletadas na migration)
-- ---------------------------------------------------------------------------
SELECT
  p.name     AS tool_name,
  count(DISTINCT p.org_id) AS orphan_org_count
FROM pre43_tools p
LEFT JOIN canonical_tools c ON c.name = p.name
WHERE p.is_system_tool = true AND c.name IS NULL
GROUP BY p.name
ORDER BY orphan_org_count DESC;

-- ---------------------------------------------------------------------------
-- 7. Decisao recomendada
-- ---------------------------------------------------------------------------
SELECT
  CASE
    WHEN sum(schema_breaking::int) = 0 AND sum(schema_drifted::int) = 0
      THEN 'Opcao C: aceitar global, sem override necessario'
    WHEN sum(schema_breaking::int) BETWEEN 1 AND 5
      THEN 'Opcao A: implementar override mechanism (ver 46-02)'
    WHEN sum(schema_breaking::int) > 5
      THEN 'Opcao A + comunicacao proativa a clientes afetados'
    ELSE 'Revisar manualmente'
  END AS decisao_recomendada,
  sum(schema_breaking::int)       AS total_schema_breaking,
  sum(schema_drifted::int)        AS total_schema_drift,
  sum(desc_drifted::int)          AS total_desc_drift
FROM drift_inventory;

ROLLBACK; -- Nao persiste nada — so leitura
