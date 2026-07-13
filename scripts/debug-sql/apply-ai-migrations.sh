#!/bin/bash

# Script para aplicar migrations de AI via psql
# Execute: bash apply-ai-migrations.sh

echo "🚀 Aplicando migrations de AI Agents..."

# Configurações do Supabase
PROJECT_REF="YOUR_PROJECT_REF"
DB_PASSWORD="your_db_password_here"  # SUBSTITUIR
DB_HOST="db.${PROJECT_REF}.supabase.co"
DB_PORT="5432"
DB_NAME="postgres"
DB_USER="postgres"

# Aplicar migration 1: Enable pgvector
echo ""
echo "📦 Migration 1: Habilitando pgvector..."
psql "postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}" \
  -f supabase/migrations/20250122000001_enable_pgvector.sql

if [ $? -eq 0 ]; then
  echo "✅ pgvector habilitado com sucesso!"
else
  echo "❌ Erro ao habilitar pgvector"
  exit 1
fi

# Aplicar migration 2: AI Infrastructure
echo ""
echo "🤖 Migration 2: Criando tabelas de AI..."
psql "postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}" \
  -f supabase/migrations/20250122000000_ai_agents_infrastructure.sql

if [ $? -eq 0 ]; then
  echo "✅ Tabelas de AI criadas com sucesso!"
else
  echo "❌ Erro ao criar tabelas de AI"
  exit 1
fi

echo ""
echo "🎉 Todas as migrations foram aplicadas com sucesso!"
echo ""
echo "📋 Verificando tabelas criadas..."
psql "postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}" \
  -c "SELECT table_name FROM information_schema.tables WHERE table_name LIKE '%ai%crmecoup%' ORDER BY table_name;"

echo ""
echo "✅ Pronto! Agora você pode fazer deploy das Edge Functions."
