-- ============================================================================
-- Audit: tabelas org-scoped com policy UPDATE/DELETE sem role check
-- ============================================================================
--
-- Fase 34-03 fechou o gap apenas em deals_crmecoup. Este script lista TODAS
-- as outras tabelas org-scoped (suffix _crmecoup ou _ecoup com coluna org_id)
-- onde policies UPDATE ou DELETE NAO mencionam role/user_has_org_role.
--
-- Esse output define o escopo de uma fase futura (34-0X "viewer role gap
-- extension") que aplicara o mesmo fix nessas tabelas.
--
-- Como rodar:
--   PGPASSWORD=... psql "<conn>" -f tests/rls/audit-viewer-role-extension.sql
--
-- Interpretacao do verdict:
--   has_role_check  -> policy ja filtra por role (owner/admin/agent/...) OK
--   NO_ROLE_CHECK   -> policy permite qualquer membro da org escrever — GAP
--
-- Policies FOR ALL (polcmd='*') tambem entram no audit: se nao tem role check
-- e nao filtra por super_admin, viewer escreve.
-- ============================================================================

\echo '=== Audit: UPDATE/DELETE/ALL policies sem role check em tabelas org-scoped ==='
\echo ''

WITH org_scoped AS (
  SELECT c.oid AS relid, c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname ~ '_(crmecoup|ecoup)$'
    AND EXISTS (
      SELECT 1
      FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name = c.relname
        AND col.column_name = 'org_id'
    )
),
write_policies AS (
  SELECT
    os.relname                                                AS table_name,
    pol.polname,
    CASE pol.polcmd
      WHEN 'w' THEN 'UPDATE'
      WHEN 'd' THEN 'DELETE'
      WHEN '*' THEN 'ALL'
      WHEN 'a' THEN 'INSERT'
      ELSE pol.polcmd::text
    END                                                       AS cmd,
    COALESCE(pg_get_expr(pol.polqual, pol.polrelid), '')      AS using_expr,
    COALESCE(pg_get_expr(pol.polwithcheck, pol.polrelid), '') AS check_expr
  FROM pg_policy pol
  JOIN org_scoped os ON os.relid = pol.polrelid
  WHERE pol.polcmd IN ('w', 'd', '*')  -- UPDATE / DELETE / ALL
)
SELECT
  table_name,
  cmd,
  polname,
  CASE
    WHEN (using_expr || ' ' || check_expr) ~* 'user_has_org_role|is_super_admin|user_is_reseller_parent|role\s*=|role\s+IN|role\s*=\s*ANY'
      THEN 'has_role_check'
    ELSE 'NO_ROLE_CHECK'
  END                                                          AS verdict,
  using_expr,
  check_expr
FROM write_policies
ORDER BY
  CASE
    WHEN (using_expr || ' ' || check_expr) ~* 'user_has_org_role|is_super_admin|user_is_reseller_parent|role\s*=|role\s+IN|role\s*=\s*ANY'
      THEN 1
    ELSE 0
  END,  -- NO_ROLE_CHECK primeiro (0 < 1)
  table_name,
  cmd,
  polname;

\echo ''
\echo '=== Summary: tabelas com pelo menos 1 policy write sem role check ==='
\echo ''

WITH org_scoped AS (
  SELECT c.oid AS relid, c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname ~ '_(crmecoup|ecoup)$'
    AND EXISTS (
      SELECT 1
      FROM information_schema.columns col
      WHERE col.table_schema = 'public'
        AND col.table_name = c.relname
        AND col.column_name = 'org_id'
    )
),
write_policies AS (
  SELECT
    os.relname AS table_name,
    pol.polname,
    pol.polcmd,
    COALESCE(pg_get_expr(pol.polqual, pol.polrelid), '')      AS using_expr,
    COALESCE(pg_get_expr(pol.polwithcheck, pol.polrelid), '') AS check_expr
  FROM pg_policy pol
  JOIN org_scoped os ON os.relid = pol.polrelid
  WHERE pol.polcmd IN ('w', 'd', '*')
),
gaps AS (
  SELECT DISTINCT table_name
  FROM write_policies
  WHERE NOT ((using_expr || ' ' || check_expr) ~* 'user_has_org_role|is_super_admin|user_is_reseller_parent|role\s*=|role\s+IN|role\s*=\s*ANY')
)
SELECT count(*) AS tabelas_com_gap, string_agg(table_name, ', ' ORDER BY table_name) AS lista
FROM gaps;
