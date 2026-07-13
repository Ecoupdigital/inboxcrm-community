-- Migration: Add Optional Fields to Organizations
-- Description: Adiciona campos timezone e industry à tabela organizations_crmecoup
-- Date: 2025-10-10

-- =====================================================
-- Adicionar campos opcionais para organizações
-- =====================================================

-- Timezone para configurações regionais
ALTER TABLE organizations_crmecoup
ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'America/Sao_Paulo';

-- Segmento da empresa (opcional)
ALTER TABLE organizations_crmecoup
ADD COLUMN IF NOT EXISTS industry TEXT;

-- =====================================================
-- COMENTÁRIOS
-- =====================================================

COMMENT ON COLUMN organizations_crmecoup.timezone IS
'Fuso horário da organização (ex: America/Sao_Paulo)';

COMMENT ON COLUMN organizations_crmecoup.industry IS
'Segmento de atuação da organização (technology, retail, services, etc)';
