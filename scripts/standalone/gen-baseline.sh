#!/usr/bin/env bash
# Gera supabase/baseline/*.sql a partir de um dump schema-only do PROD (read-only).
#
# Uso:
#   export PROD_DB_URL="<connection string do pooler, ver memória supabase_credentials.md>"
#   bash scripts/standalone/gen-baseline.sh
#
# Nunca imprime a connection string (sem `set -x`). Zero writes no prod: só
# `supabase db dump` (pg_dump por baixo), `psql -Atc SELECT` e `\copy ... TO`.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE_DIR="$REPO_ROOT/supabase/baseline"
SEEDS_DIR="$BASELINE_DIR/seeds"
mkdir -p "$SEEDS_DIR"

# --- 1. Pré-condições ---
[[ -n "${PROD_DB_URL:-}" ]] || { echo "ERRO: exporte PROD_DB_URL (ver memória supabase_credentials.md)"; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "ERRO: docker não encontrado no PATH"; exit 1; }
command -v psql >/dev/null 2>&1 || { echo "ERRO: psql não encontrado no PATH"; exit 1; }
command -v supabase >/dev/null 2>&1 || { echo "ERRO: supabase CLI não encontrado no PATH"; exit 1; }

# --- 2. Descobrir versão do servidor prod ---
echo "==> Descobrindo versão do servidor prod..."
SERVER_VERSION="$(psql "$PROD_DB_URL" -Atc "SHOW server_version;")"
SERVER_MAJOR="${SERVER_VERSION%%.*}"
echo "Servidor prod: PostgreSQL $SERVER_VERSION (major $SERVER_MAJOR)"

LOCAL_PGDUMP_MAJOR="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
echo "pg_dump local: major $LOCAL_PGDUMP_MAJOR"

SCHEMA_FILE="$BASELINE_DIR/01-schema.sql"

# --- 3. Gerar 01-schema.sql ---
# Caminho A (preferido): `supabase db dump` usa pg_dump DOCKERIZADO com a
# versão certa internamente (baixa supabase/postgres:<major>.x), já exclui
# os schemas gerenciados (auth/storage/realtime/cron/extensions/vault/...)
# e já neutraliza CREATE PUBLICATION supabase_realtime / event triggers.
echo "==> Caminho A: supabase db dump (pg_dump dockerizado, schema-only automático)"
CAMINHO_B=0
if ! (cd "$REPO_ROOT" && supabase db dump --db-url "$PROD_DB_URL" -f "$SCHEMA_FILE"); then
  echo "AVISO: Caminho A falhou, tentando Caminho B (docker pg_dump direto)..."
  CAMINHO_B=1
fi

if [[ "$CAMINHO_B" == "1" ]]; then
  echo "==> Caminho B: docker run postgres:${SERVER_MAJOR} pg_dump --schema-only --schema=public"
  # Mantém GRANTs (para anon/authenticated/service_role) -- NÃO usar --no-privileges.
  docker run --rm --network host "postgres:${SERVER_MAJOR}" \
    pg_dump "$PROD_DB_URL" --schema-only --schema=public --no-owner > "$SCHEMA_FILE"
fi

[ -s "$SCHEMA_FILE" ] || { echo "ERRO: $SCHEMA_FILE não foi gerado ou está vazio"; exit 1; }
echo "Gerado: $SCHEMA_FILE ($(wc -c < "$SCHEMA_FILE") bytes, $(grep -c '^CREATE TABLE' "$SCHEMA_FILE") CREATE TABLE)"

# --- 4. Gerar 03-storage.sql (buckets + policies de storage.objects) ---
echo "==> Gerando 03-storage.sql (buckets + policies)"
STORAGE_FILE="$BASELINE_DIR/03-storage.sql"
{
  echo "-- Gerado por gen-baseline.sh. Buckets + policies de storage.objects do PROD."
  echo "-- storage.objects já existe na imagem base (auth/storage schemas gerenciados)."
  echo ""
  echo "-- Buckets"
  psql "$PROD_DB_URL" -Atc "
    SELECT format(
      'INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES (%L, %L, %L, %L, %L::text[]) ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;',
      id, name, public, file_size_limit, allowed_mime_types
    ) FROM storage.buckets ORDER BY id;"
  echo ""
  echo "-- Policies de storage.objects (extraídas de pg_dump -t storage.objects, idempotentes via DROP POLICY IF EXISTS)"
  docker run --rm --network host "postgres:${SERVER_MAJOR}" \
    pg_dump "$PROD_DB_URL" --schema-only -t storage.objects --no-owner 2>/dev/null \
    | gawk '
        # Nome da policy pode vir com aspas ("Nome com espaço") ou sem
        # (identificador simples, ex: deal_att_delete_org). Capturar os dois
        # casos e sempre citar o nome no DROP POLICY, pra funcionar mesmo com
        # nomes que tenham acento/espaço.
        /^CREATE POLICY/ {
          capturing = 1; buf = ""; name = "";
          if (match($0, /^CREATE POLICY "([^"]+)"/, arr)) {
            name = arr[1];
          } else if (match($0, /^CREATE POLICY ([A-Za-z_][A-Za-z0-9_]*) /, arr)) {
            name = arr[1];
          }
        }
        capturing { buf = buf $0 "\n"; }
        capturing && /;$/ {
          if (name != "") {
            print "DROP POLICY IF EXISTS \"" name "\" ON storage.objects;";
          }
          printf "%s", buf;
          print "";
          capturing = 0;
        }
      '
} > "$STORAGE_FILE"
echo "Gerado: $STORAGE_FILE ($(wc -l < "$STORAGE_FILE") linhas)"

# --- 5. Gerar seeds globais (CSVs + 02-seeds-globais.sql) ---
# Tabelas de catálogo global sem as quais a instância nova não funciona
# (confirmado via grep "INSERT INTO" em migrations + \d de cada tabela):
#   - permissions_crmecoup, role_permissions_crmecoup, user_roles_crmecoup
#     (papéis/permissões de sistema, org_id IS NULL / is_system=true)
#   - ai_tools_crmecoup (org_id IS NULL, tools de sistema)
#   - plans_ecoup (NÃO "plans_crmecoup" -- nome real confirmado no prod)
echo "==> Exportando seeds globais (CSV)"
psql "$PROD_DB_URL" -c "\copy (SELECT * FROM public.permissions_crmecoup ORDER BY name) TO '$SEEDS_DIR/permissions.csv' CSV HEADER"
psql "$PROD_DB_URL" -c "\copy (SELECT * FROM public.user_roles_crmecoup WHERE org_id IS NULL ORDER BY name) TO '$SEEDS_DIR/user_roles_system.csv' CSV HEADER"
psql "$PROD_DB_URL" -c "\copy (SELECT rp.* FROM public.role_permissions_crmecoup rp JOIN public.user_roles_crmecoup r ON r.id = rp.role_id WHERE r.org_id IS NULL ORDER BY rp.role_id, rp.permission_id) TO '$SEEDS_DIR/role_permissions.csv' CSV HEADER"
psql "$PROD_DB_URL" -c "\copy (SELECT * FROM public.ai_tools_crmecoup WHERE org_id IS NULL ORDER BY name) TO '$SEEDS_DIR/ai_tools_system.csv' CSV HEADER"
psql "$PROD_DB_URL" -c "\copy (SELECT * FROM public.plans_ecoup ORDER BY slug) TO '$SEEDS_DIR/plans.csv' CSV HEADER"

for f in permissions user_roles_system role_permissions ai_tools_system plans; do
  echo "  seeds/$f.csv: $(($(wc -l < "$SEEDS_DIR/$f.csv") - 1)) linhas de dado"
done

# --- 6. Resumo ---
echo ""
echo "==> Resumo"
echo "01-schema.sql: $(wc -c < "$SCHEMA_FILE") bytes, $(grep -c '^CREATE TABLE' "$SCHEMA_FILE") CREATE TABLE"
echo "03-storage.sql: $(wc -l < "$STORAGE_FILE") linhas"
echo "Seeds em $SEEDS_DIR/*.csv"
echo ""
echo "Próximos passos manuais: sanitizar 01-schema.sql (ver docs/standalone/BASELINE.md)"
echo "e criar 02-seeds-globais.sql (carrega os CSVs de forma idempotente)."
