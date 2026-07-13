#!/bin/bash

# Script para aplicar migration AI Tools Infrastructure
# Usando Supabase CLI
#
# Required env vars:
#   DB_PASSWORD - PostgreSQL database password
# Usage: DB_PASSWORD=xxx ./apply-tools-migration.sh

echo "🚀 Aplicando migration: AI Tools Infrastructure..."
echo ""

# Verificar se está no diretório correto
if [ ! -d "supabase/migrations" ]; then
  echo "❌ Erro: Execute este script na raiz do projeto (inbox-deal-flow)"
  exit 1
fi

# Verificar se o arquivo existe
MIGRATION_FILE="supabase/migrations/20250122000002_ai_tools_infrastructure.sql"
if [ ! -f "$MIGRATION_FILE" ]; then
  echo "❌ Erro: Arquivo de migration não encontrado: $MIGRATION_FILE"
  exit 1
fi

echo "📄 Migration encontrada: $MIGRATION_FILE"
echo ""
echo "Aplicando migration no Supabase..."
echo ""

# Aplicar migration usando Supabase CLI
supabase db push --db-url "postgresql://postgres.YOUR_PROJECT_REF:${DB_PASSWORD:?DB_PASSWORD env var required}@aws-0-sa-east-1.pooler.supabase.com:6543/postgres"

if [ $? -eq 0 ]; then
  echo ""
  echo "✅ Migration aplicada com sucesso!"
  echo ""
  echo "Tabelas criadas:"
  echo "  - ai_tool_executions_crmecoup"
  echo "  - ai_custom_tools_crmecoup"
  echo ""
  echo "Colunas adicionadas em ai_configurations_crmecoup:"
  echo "  - enabled_tools (JSONB)"
  echo "  - tool_config (JSONB)"
  echo ""
else
  echo ""
  echo "❌ Erro ao aplicar migration"
  echo "Tente aplicar manualmente via Supabase Dashboard → SQL Editor"
  exit 1
fi
