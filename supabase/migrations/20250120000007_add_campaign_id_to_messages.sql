-- Migration: Add campaign_id to messages_crmecoup
-- Description: Adiciona coluna campaign_id na tabela messages_crmecoup para rastrear mensagens de campanhas
-- Date: 2025-01-20

-- Adicionar coluna campaign_id na tabela messages_crmecoup
ALTER TABLE messages_crmecoup 
ADD COLUMN campaign_id UUID REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE;

-- Criar índice para performance
CREATE INDEX IF NOT EXISTS idx_messages_campaign_id ON messages_crmecoup(campaign_id);
