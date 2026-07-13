#!/usr/bin/env bash
# scripts/standalone/deploy-instance.sh — Fase 91 Plano 05 (Standalone Install)
#
# Deploy idempotente de uma instância NOVA (standalone): link do projeto,
# baseline (schema + seeds + storage + cron), marca migrations existentes
# como aplicadas (go-forward), aplica migrations novas, deploy de edge
# functions, checagem de secrets obrigatórios e verify-instance.sql.
#
# NUNCA rodar contra o project-ref de produção da EcoUp — o script recusa
# explicitamente. Este script é só para instâncias novas (ver INSTALL.md).
#
# Uso:
#   scripts/standalone/deploy-instance.sh --project-ref <ref> --db-url <postgres url> [--skip-baseline] [--dry-run]
#
# Env obrigatória (exceto em --dry-run): SUPABASE_ACCESS_TOKEN (token pessoal
# de https://supabase.com/dashboard/account/tokens, usado por `supabase link`
# e `supabase functions deploy`/`secrets`).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE_DIR="$REPO_ROOT/supabase/baseline"
PROD_REF="YOUR_PROJECT_REF"

PROJECT_REF=""
DB_URL=""
SKIP_BASELINE=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Uso: scripts/standalone/deploy-instance.sh --project-ref <ref> --db-url <postgres url> [--skip-baseline] [--dry-run]

  --project-ref  Project ref do projeto Supabase NOVO (não o prod EcoUp)
  --db-url       Connection string Postgres (pooler, session mode)
  --skip-baseline  Pula a aplicação do baseline (assume já aplicado)
  --dry-run      Imprime o plano de ação e sai sem executar nada
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-ref) PROJECT_REF="${2:-}"; shift 2 ;;
    --db-url) DB_URL="${2:-}"; shift 2 ;;
    --skip-baseline) SKIP_BASELINE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Argumento desconhecido: $1" >&2; usage; exit 1 ;;
  esac
done

echo "==> Guardas"

if [[ -z "$PROJECT_REF" || -z "$DB_URL" ]]; then
  echo "ERRO: --project-ref e --db-url são obrigatórios." >&2
  usage
  exit 1
fi

if [[ "$PROJECT_REF" == "$PROD_REF" ]]; then
  echo "RECUSADO: '$PROD_REF' é o projeto de PRODUÇÃO da EcoUp. Este script é só para instâncias NOVAS (standalone) — nunca para reaplicar sobre o prod existente." >&2
  exit 1
fi

if [[ "$DRY_RUN" == "1" ]]; then
  echo "[dry-run] Nenhum comando real será executado. Plano de ação para project-ref=$PROJECT_REF:"
  echo "[dry-run] 1. Checar ferramentas no PATH: supabase, psql, node"
  echo "[dry-run] 2. supabase link --project-ref $PROJECT_REF (requer SUPABASE_ACCESS_TOKEN)"
  if [[ "$SKIP_BASELINE" == "1" ]]; then
    echo "[dry-run] 3. Baseline: PULADO (--skip-baseline)"
  else
    echo "[dry-run] 3. Aplicar (se ainda não aplicado): 00-prelude.sql, 01-schema.sql, 02-seeds-globais.sql, 03-storage.sql, 04-cron-jobs.sql"
    echo "[dry-run]    + checar app_config_internal/vault (05-gucs.sql.template) e avisar se ausente"
  fi
  echo "[dry-run] 4. Marcar supabase_migrations.schema_migrations com as versions locais de supabase/migrations/*.sql + supabase db push (migrations novas, se houver)"
  echo "[dry-run] 5. supabase functions deploy --project-ref $PROJECT_REF"
  echo "[dry-run] 6. Checar supabase secrets list --project-ref $PROJECT_REF contra os obrigatórios de supabase/secrets.example"
  echo "[dry-run] 7. psql \$DB_URL -Atf scripts/standalone/verify-instance.sql"
  echo "[dry-run] Nada foi executado (dry-run)."
  exit 0
fi

echo "==> Passo 1/8: verificando ferramentas"
MISSING=()
for tool in supabase psql node; do
  command -v "$tool" >/dev/null 2>&1 || MISSING+=("$tool")
done
if [[ ${#MISSING[@]} -gt 0 ]]; then
  echo "ERRO: ferramentas faltando no PATH: ${MISSING[*]}" >&2
  exit 1
fi
echo "OK: supabase, psql, node presentes."

echo "==> Passo 2/8: link do projeto"
if [[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  echo "ERRO: variável SUPABASE_ACCESS_TOKEN ausente. Gere um token pessoal em https://supabase.com/dashboard/account/tokens e exporte antes de rodar (export SUPABASE_ACCESS_TOKEN=...)." >&2
  exit 1
fi
echo "AVISO: 'supabase link' reescreve o link local deste repo. Para voltar a apontar pro prod EcoUp depois: supabase link --project-ref $PROD_REF"
( cd "$REPO_ROOT" && supabase link --project-ref "$PROJECT_REF" )

echo "==> Passo 3/8: baseline"
if [[ "$SKIP_BASELINE" == "1" ]]; then
  echo "PULADO (--skip-baseline)"
else
  ALREADY_APPLIED="$(psql "$DB_URL" -Atc "SELECT to_regclass('public.organizations_crmecoup') IS NOT NULL" 2>/dev/null || echo f)"
  if [[ "$ALREADY_APPLIED" == "t" ]]; then
    echo "Baseline já aplicado (organizations_crmecoup existe). Pulando 00-04."
  else
    for f in 00-prelude.sql 01-schema.sql 02-seeds-globais.sql 03-storage.sql 04-cron-jobs.sql; do
      echo "  -> aplicando $f"
      ( cd "$REPO_ROOT" && psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$BASELINE_DIR/$f" )
    done
  fi

  # GUCs (05-gucs.sql.template) contêm secrets — nunca aplicados por este
  # script. Mecanismo real (corrigido na Fase 91-03 sobre a premissa
  # original do CONTEXT.md, que citava GUCs app.settings.* — código morto):
  # tabela app_config_internal (Seção A) + Supabase Vault (Seção B).
  GUC_SET="$(psql "$DB_URL" -Atc "SELECT EXISTS (SELECT 1 FROM public.app_config_internal WHERE key='supabase_url' AND value IS NOT NULL AND value <> '')" 2>/dev/null || echo f)"
  if [[ "$GUC_SET" != "t" ]]; then
    echo "AVISO: app_config_internal.supabase_url ainda não preenchido. SEM ISSO AS AUTOMAÇÕES FALHAM EM SILÊNCIO. Preencha supabase/baseline/05-gucs.sql.template (Seção A) no SQL editor / psql \$DB_URL."
  fi
  VAULT_SET="$(psql "$DB_URL" -Atc "SELECT EXISTS (SELECT 1 FROM vault.secrets WHERE name='cron_secret')" 2>/dev/null || echo f)"
  if [[ "$VAULT_SET" != "t" ]]; then
    echo "AVISO: vault secret 'cron_secret' ainda não criado. 9 jobs HTTP do cron dependem dele. Preencha supabase/baseline/05-gucs.sql.template (Seção B)."
  fi
fi

echo "==> Passo 4/8: marcar migrations existentes como aplicadas (go-forward) + aplicar novas"
psql "$DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
  version text PRIMARY KEY,
  statements text[],
  name text
);
SQL

{
  for f in "$REPO_ROOT"/supabase/migrations/*.sql; do
    v="$(basename "$f" | cut -d_ -f1)"
    echo "INSERT INTO supabase_migrations.schema_migrations(version) VALUES ('$v') ON CONFLICT DO NOTHING;"
  done
} | psql "$DB_URL" -v ON_ERROR_STOP=1

echo "  -> checando migrations pendentes além do baseline (dry-run)"
( cd "$REPO_ROOT" && supabase db push --db-url "$DB_URL" --dry-run ) || true
echo "  -> aplicando migrations novas, se houver (idempotente: nada pendente = no-op)"
# Problema conhecido: o repo tem 10 pares de migrations com o MESMO prefixo de
# versão (timestamps duplicados). schema_migrations tem 1 linha por versão,
# então o CLI sempre lista o segundo arquivo de cada par como "pendente" e o
# db push recusa (exit != 0) mesmo com o conteúdo já aplicado pelo baseline.
# NÃO usar --include-all (re-executaria SQL antigo). Até o fix definitivo
# (renomear as duplicatas + repair), o db push aqui é tolerado com aviso: o
# verify-instance.sql do passo 7 continua sendo o gate real da instalação.
if ! ( cd "$REPO_ROOT" && supabase db push --db-url "$DB_URL" ); then
  echo "AVISO: 'supabase db push' recusou (provável: as 10 migrations de versão duplicada listadas acima)."
  echo "       Conteúdo delas já está no baseline. Prosseguindo; o verify do passo 7 é o gate."
fi

echo "==> Passo 5/8: deploy de Edge Functions"
( cd "$REPO_ROOT" && supabase functions deploy --project-ref "$PROJECT_REF" )

echo "==> Passo 6/8: checando secrets obrigatórios"
MANDATORY_KEYS="$(awk '
  /^# =+ OBRIGATORIOS/ {flag=1; next}
  flag && /^# =+/ {flag=0}
  flag && /^[A-Z_0-9]+=/ {sub(/=.*/,""); print}
' "$REPO_ROOT/supabase/secrets.example")"
SET_KEYS="$(supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null | awk 'NR>1{print $1}')"
MISSING_SECRETS=()
for k in $MANDATORY_KEYS; do
  echo "$SET_KEYS" | grep -qx "$k" || MISSING_SECRETS+=("$k")
done
if [[ ${#MISSING_SECRETS[@]} -gt 0 ]]; then
  echo "AVISO: secrets obrigatórios ausentes: ${MISSING_SECRETS[*]}. Preencha supabase/secrets.env (a partir de supabase/secrets.example) e rode: supabase secrets set --project-ref $PROJECT_REF --env-file supabase/secrets.env"
else
  echo "OK: todos os secrets obrigatórios presentes."
fi

echo "==> Passo 7/8: verify-instance.sql"
VERIFY_OUT="$(psql "$DB_URL" -Atf "$REPO_ROOT/scripts/standalone/verify-instance.sql")"
echo "$VERIFY_OUT"
if echo "$VERIFY_OUT" | grep -q "^FAIL"; then
  echo "ERRO: verify-instance.sql encontrou FAIL(s) acima. Corrija antes de prosseguir (ver docs/standalone/CRON_JOBS.md e supabase/baseline/05-gucs.sql.template)." >&2
  exit 1
fi

echo "==> Passo 8/8: resumo"
cat <<EOF

==============================================================
Deploy da instância '$PROJECT_REF' concluído.

Aplicado:
  - Baseline (schema + seeds + storage + cron jobs): $( [[ "$SKIP_BASELINE" == "1" ]] && echo "PULADO (--skip-baseline)" || echo "OK" )
  - Migrations marcadas como aplicadas + supabase db push
  - Edge Functions deployadas
  - verify-instance.sql: sem FAIL

Avisos pendentes (se houver, ver acima): GUCs (app_config_internal/vault), secrets faltando.

Próximos passos (ver INSTALL.md na raiz do repo):
  1. Bootstrap de organização: scripts/standalone/bootstrap-instance.mjs
  2. Configurar e subir o frontend (localhost ou VPS/Coolify)
  3. Rodar o smoke test final
==============================================================
EOF
