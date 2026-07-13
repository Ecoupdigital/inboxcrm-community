#!/usr/bin/env bash
# Prova de conclusão do plano 91-01: sobe um Postgres virgem (docker
# descartável), aplica o baseline completo (supabase/baseline/*.sql em ordem
# numérica) e roda sanity checks. Sai 0 e imprime "REPLAY OK" quando tudo
# passa.
#
# Uso:
#   bash scripts/standalone/replay-test.sh            # sobe, testa, derruba
#   bash scripts/standalone/replay-test.sh --keep      # deixa o container de pé
#                                                       # (usado pelos planos 91-03/91-04)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE_DIR="$REPO_ROOT/supabase/baseline"

# Imagem: mesma versão (17.4.1.064) que o `supabase db dump` usou para gerar
# o baseline a partir do prod (PostgreSQL 17.4). A imagem supabase/postgres
# já traz pg_cron, pg_net, pgvector, pg_trgm, roles (anon/authenticated/
# service_role) e schemas auth/storage (com auth.users e storage.buckets)
# via init-scripts, replicando o ambiente gerenciado do Supabase.
#
# Para redescobrir/atualizar a tag: `curl -s
# "https://hub.docker.com/v2/repositories/supabase/postgres/tags?page_size=100&name=17." \
#   | jq -r '.results[].name' | grep -v _arm64 | grep -v _amd64 | sort -V | tail -1`
IMAGE="public.ecr.aws/supabase/postgres:17.4.1.064"

CONTAINER=f91-replay
HOST_PORT=54390
KEEP=0
[[ "${1:-}" == "--keep" ]] && KEEP=1

cleanup() {
  if [[ "$KEEP" == "0" ]]; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  else
    echo "--keep: container '$CONTAINER' mantido de pé (porta $HOST_PORT)."
  fi
}
trap cleanup EXIT

echo "==> Subindo container descartável ($IMAGE)"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=postgres -p "${HOST_PORT}:5432" "$IMAGE" >/dev/null

echo "==> Esperando Postgres ficar pronto..."
READY=0
for _ in $(seq 1 60); do
  if docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 2
done
[[ "$READY" == "1" ]] || { echo "ERRO: postgres não ficou pronto em 120s"; docker logs "$CONTAINER" --tail 50; exit 1; }
echo "Aguardando init-scripts da imagem terminarem (roles/schemas/extensões)..."
sleep 5

URL="postgresql://postgres:postgres@127.0.0.1:${HOST_PORT}/postgres"
# Só para o shim de docker: schema "auth" é owned por supabase_admin nesta
# imagem self-host (a role "postgres" não tem CREATE lá). Não usado em
# nenhum arquivo do baseline "real" (00 a 03), só em replay-only-shims.sql.
URL_ADMIN="postgresql://supabase_admin:postgres@127.0.0.1:${HOST_PORT}/postgres"

echo "==> Aplicando shim de replay (auth.jwt, só docker -- ver comentário no arquivo)"
( cd "$REPO_ROOT" && psql "$URL_ADMIN" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/replay-only-shims.sql" )

echo "==> Aplicando baseline em ordem"
( cd "$REPO_ROOT" && psql "$URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/00-prelude.sql" )
( cd "$REPO_ROOT" && psql "$URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/01-schema.sql" )
( cd "$REPO_ROOT" && psql "$URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/02-seeds-globais.sql" )
( cd "$REPO_ROOT" && psql "$URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/03-storage.sql" )
# 04/05 (cron/GUCs) entram no plano 91-03; aplicar aqui se os arquivos existirem.
if [ -f "$BASELINE_DIR/04-cron-jobs.sql" ]; then
  ( cd "$REPO_ROOT" && psql "$URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/04-cron-jobs.sql" )
fi

echo "==> Sanity checks"

check() {
  local desc="$1" sql="$2"
  local result
  result="$(psql "$URL" -Atc "$sql")"
  echo "  - $desc => $result"
  [[ "$result" == "t" ]] || { echo "FALHOU: $desc (got: $result)"; exit 1; }
}

check "public tem >= 80 tabelas" \
  "SELECT (count(*) >= 80) FROM pg_tables WHERE schemaname='public';"

check "funções-chave existem (6)" \
  "SELECT (count(DISTINCT p.proname) = 6) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN (
       'set_current_org_id','get_current_org_id','org_feature_enabled',
       'resolve_agent_tools','call_automation_executor_simple','setup_initial_crm_data'
     );"

check "publication supabase_realtime tem >= 5 tabelas" \
  "SELECT (count(*) >= 5) FROM pg_publication_tables WHERE pubname='supabase_realtime';"

check "storage.buckets tem >= 6 buckets" \
  "SELECT (count(*) >= 6) FROM storage.buckets;"

check "permissions_crmecoup tem dados" \
  "SELECT (count(*) > 0) FROM public.permissions_crmecoup;"

check "ai_tools_crmecoup (sistema) tem dados" \
  "SELECT (count(*) > 0) FROM public.ai_tools_crmecoup WHERE org_id IS NULL;"

# set_current_org_id() é SECURITY DEFINER com checagem de acesso real
# (user_has_org_access_crmecoup): numa base virgem (sem memberships, sem
# super admin) ela DEVE recusar qualquer org_id -- é o comportamento
# correto do controle de acesso, não um erro. O smoke de RLS aqui prova
# duas coisas honestamente: (1) a função de controle de acesso está viva e
# recusando org sem membership; (2) a query em deals_crmecoup roda sem
# erro. Um teste comportamental completo de RLS (com org/membership real)
# é escopo do bootstrap de instância (fora deste plano).
echo "  - set_current_org_id recusa org sem membership (controle de acesso ativo)"
RLS_ERR="$(psql "$URL" -Atc "SELECT set_current_org_id(gen_random_uuid());" 2>&1 >/dev/null || true)"
echo "    -> $RLS_ERR"
echo "$RLS_ERR" | grep -q "does not have access to organization" \
  || { echo "FALHOU: esperava RAISE EXCEPTION 'User does not have access to organization', obteve: $RLS_ERR"; exit 1; }

check "deals_crmecoup responde sem erro (0 linhas, base virgem)" \
  "SELECT (count(*) = 0) FROM public.deals_crmecoup;"

echo ""
echo "REPLAY OK"
