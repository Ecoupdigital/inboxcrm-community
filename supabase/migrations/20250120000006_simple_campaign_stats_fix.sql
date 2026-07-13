-- Migration: Simple campaign stats fix
-- Description: Versão simplificada da função update_campaign_stats para debug
-- Date: 2025-01-20

-- Recriar a função update_campaign_stats de forma mais simples
CREATE OR REPLACE FUNCTION update_campaign_stats(
    campaign_id_param UUID,
    stat_type TEXT,
    increment INTEGER DEFAULT 1
) RETURNS VOID AS $$
BEGIN
    -- Atualizar contadores na tabela de campanhas
    UPDATE campaigns_crmecoup SET
        sent_count = sent_count + CASE WHEN stat_type = 'sent' THEN increment ELSE 0 END,
        delivered_count = delivered_count + CASE WHEN stat_type = 'delivered' THEN increment ELSE 0 END,
        read_count = read_count + CASE WHEN stat_type = 'read' THEN increment ELSE 0 END,
        replied_count = replied_count + CASE WHEN stat_type = 'replied' THEN increment ELSE 0 END,
        failed_count = failed_count + CASE WHEN stat_type = 'failed' THEN increment ELSE 0 END
    WHERE id = campaign_id_param;
END;
$$ LANGUAGE plpgsql;
