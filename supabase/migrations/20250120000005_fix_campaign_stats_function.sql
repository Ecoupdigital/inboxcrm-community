-- Migration: Fix campaign stats function
-- Description: Corrige a função update_campaign_stats para garantir que as métricas sejam atualizadas corretamente
-- Date: 2025-01-20

-- Recriar a função update_campaign_stats com logs de debug
CREATE OR REPLACE FUNCTION update_campaign_stats(
    campaign_id_param UUID,
    stat_type TEXT,
    increment INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
    current_date DATE := CURRENT_DATE;
    current_hour INTEGER := EXTRACT(hour FROM NOW());
    stats_record RECORD;
BEGIN
    -- Log de debug
    RAISE NOTICE 'Updating campaign stats: campaign_id=%, stat_type=%, increment=%', 
        campaign_id_param, stat_type, increment;
    
    -- Inserir ou atualizar estatística por hora
    INSERT INTO campaign_stats_crmecoup (campaign_id, date, hour, sent_count, delivered_count, read_count, replied_count, failed_count)
    VALUES (
        campaign_id_param, 
        current_date, 
        current_hour,
        CASE WHEN stat_type = 'sent' THEN increment ELSE 0 END,
        CASE WHEN stat_type = 'delivered' THEN increment ELSE 0 END,
        CASE WHEN stat_type = 'read' THEN increment ELSE 0 END,
        CASE WHEN stat_type = 'replied' THEN increment ELSE 0 END,
        CASE WHEN stat_type = 'failed' THEN increment ELSE 0 END
    )
    ON CONFLICT (campaign_id, date, hour) 
    DO UPDATE SET
        sent_count = campaign_stats_crmecoup.sent_count + CASE WHEN stat_type = 'sent' THEN increment ELSE 0 END,
        delivered_count = campaign_stats_crmecoup.delivered_count + CASE WHEN stat_type = 'delivered' THEN increment ELSE 0 END,
        read_count = campaign_stats_crmecoup.read_count + CASE WHEN stat_type = 'read' THEN increment ELSE 0 END,
        replied_count = campaign_stats_crmecoup.replied_count + CASE WHEN stat_type = 'replied' THEN increment ELSE 0 END,
        failed_count = campaign_stats_crmecoup.failed_count + CASE WHEN stat_type = 'failed' THEN increment ELSE 0 END;
        
    -- Atualizar contadores na tabela de campanhas
    UPDATE campaigns_crmecoup SET
        sent_count = sent_count + CASE WHEN stat_type = 'sent' THEN increment ELSE 0 END,
        delivered_count = delivered_count + CASE WHEN stat_type = 'delivered' THEN increment ELSE 0 END,
        read_count = read_count + CASE WHEN stat_type = 'read' THEN increment ELSE 0 END,
        replied_count = replied_count + CASE WHEN stat_type = 'replied' THEN increment ELSE 0 END,
        failed_count = failed_count + CASE WHEN stat_type = 'failed' THEN increment ELSE 0 END
    WHERE id = campaign_id_param;
    
    -- Verificar se a atualização foi bem-sucedida
    SELECT * INTO stats_record FROM campaigns_crmecoup WHERE id = campaign_id_param;
    RAISE NOTICE 'Campaign stats after update: sent=%, delivered=%, read=%, replied=%, failed=%', 
        stats_record.sent_count, stats_record.delivered_count, stats_record.read_count, 
        stats_record.replied_count, stats_record.failed_count;
END;
$$ LANGUAGE plpgsql;
