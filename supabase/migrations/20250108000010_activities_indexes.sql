-- Migration: Add Indexes to Activities Table
-- Description: Adiciona índices para otimizar consultas de atividades
-- Date: 2025-01-08

-- Índice para filtrar por org_id (já usado em RLS, mas explícito para performance)
CREATE INDEX IF NOT EXISTS idx_activities_org_id
ON activities_crmecoup(org_id);

-- Índice para filtrar por tipo
CREATE INDEX IF NOT EXISTS idx_activities_type
ON activities_crmecoup(type);

-- Índice para ordenação por data de criação (usado em ORDER BY)
CREATE INDEX IF NOT EXISTS idx_activities_created_at
ON activities_crmecoup(created_at DESC);

-- Índice composto para filtro comum: org_id + type + created_at
CREATE INDEX IF NOT EXISTS idx_activities_org_type_created
ON activities_crmecoup(org_id, type, created_at DESC);

-- Índice GIN para busca dentro do payload_json (futuro)
CREATE INDEX IF NOT EXISTS idx_activities_payload_json
ON activities_crmecoup USING GIN (payload_json);

COMMENT ON INDEX idx_activities_org_id IS 'Performance: filtro por organização';
COMMENT ON INDEX idx_activities_type IS 'Performance: filtro por tipo de atividade';
COMMENT ON INDEX idx_activities_created_at IS 'Performance: ordenação por data';
COMMENT ON INDEX idx_activities_org_type_created IS 'Performance: query comum org+type+data';
COMMENT ON INDEX idx_activities_payload_json IS 'Performance: busca full-text no payload JSON';
