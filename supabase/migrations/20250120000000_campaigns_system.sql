-- Migration: Sistema de Campanhas de Marketing
-- Description: Adiciona sistema completo de campanhas com envio em massa, delay configurável e integração CRM
-- Date: 2025-01-20

-- =======================
-- 1. CAMPANHAS
-- =======================

-- Tabela principal de campanhas
CREATE TABLE IF NOT EXISTS public.campaigns_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled')),
    
    -- Configuração de canal
    channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
    
    -- Template da mensagem
    message_template TEXT NOT NULL,
    media_url TEXT, -- URL da mídia (imagem, vídeo, documento)
    media_type TEXT CHECK (media_type IN ('image', 'video', 'document', 'audio')),
    
    -- Configuração de delay
    delay_min_seconds INTEGER DEFAULT 5,
    delay_max_seconds INTEGER DEFAULT 15,
    
    -- Agendamento
    scheduled_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    
    -- Estatísticas
    total_contacts INTEGER DEFAULT 0,
    sent_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    delivered_count INTEGER DEFAULT 0,
    read_count INTEGER DEFAULT 0,
    replied_count INTEGER DEFAULT 0,
    
    -- Metadados
    created_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Tabela de mensagens de campanha
CREATE TABLE IF NOT EXISTS public.campaign_messages_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
    
    -- Conteúdo da mensagem (processado com placeholders)
    message_body TEXT NOT NULL,
    media_url TEXT,
    media_type TEXT,
    
    -- Status do envio
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'delivered', 'read', 'failed', 'cancelled')),
    
    -- Agendamento individual
    scheduled_at TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ,
    
    -- Resultado do envio
    provider_message_id TEXT, -- ID da mensagem no provedor (UAZ API)
    error_message TEXT,
    
    -- Integração com conversas
    conversation_id UUID REFERENCES conversations_crmecoup(id),
    
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Tabela de filtros de campanha (para seleção de contatos)
CREATE TABLE IF NOT EXISTS public.campaign_filters_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE,
    
    -- Tipo de filtro
    filter_type TEXT NOT NULL CHECK (filter_type IN ('deals', 'contacts', 'tags', 'custom')),
    
    -- Configuração do filtro (JSONB para flexibilidade)
    filter_config JSONB NOT NULL DEFAULT '{}',
    
    -- Exemplos de filter_config:
    -- Para deals: {"pipeline_id": "uuid", "stage_ids": ["uuid1", "uuid2"], "date_range": {"start": "2024-01-01", "end": "2024-12-31"}}
    -- Para contatos: {"contact_ids": ["uuid1", "uuid2"]}
    -- Para tags: {"tags": ["vip", "hot_lead"]}
    -- Para custom: {"sql_condition": "contacts_crmecoup.attributes_json->>'empresa' = 'Tech Corp'"}
    
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Tabela de estatísticas de campanha (para relatórios)
CREATE TABLE IF NOT EXISTS public.campaign_stats_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE,
    
    -- Métricas por período
    date DATE NOT NULL,
    hour INTEGER, -- 0-23, NULL para métricas diárias
    
    -- Contadores
    sent_count INTEGER DEFAULT 0,
    delivered_count INTEGER DEFAULT 0,
    read_count INTEGER DEFAULT 0,
    replied_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(campaign_id, date, hour)
);

-- =======================
-- 2. ÍNDICES E PERFORMANCE
-- =======================

-- Índices para campanhas
CREATE INDEX IF NOT EXISTS idx_campaigns_org_id_status ON campaigns_crmecoup(org_id, status);
CREATE INDEX IF NOT EXISTS idx_campaigns_created_by ON campaigns_crmecoup(created_by);
CREATE INDEX IF NOT EXISTS idx_campaigns_scheduled_at ON campaigns_crmecoup(scheduled_at) WHERE scheduled_at IS NOT NULL;

-- Índices para mensagens de campanha
CREATE INDEX IF NOT EXISTS idx_campaign_messages_campaign_id ON campaign_messages_crmecoup(campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_contact_id ON campaign_messages_crmecoup(contact_id);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_status ON campaign_messages_crmecoup(status);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_scheduled_at ON campaign_messages_crmecoup(scheduled_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_campaign_messages_conversation_id ON campaign_messages_crmecoup(conversation_id);

-- Índices para filtros
CREATE INDEX IF NOT EXISTS idx_campaign_filters_campaign_id ON campaign_filters_crmecoup(campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_filters_type ON campaign_filters_crmecoup(filter_type);

-- Índices para estatísticas
CREATE INDEX IF NOT EXISTS idx_campaign_stats_campaign_id_date ON campaign_stats_crmecoup(campaign_id, date);

-- =======================
-- 3. ROW LEVEL SECURITY
-- =======================

-- RLS para campanhas
ALTER TABLE campaigns_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can access org campaigns" ON campaigns_crmecoup;
CREATE POLICY "Users can access org campaigns" ON campaigns_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- RLS para mensagens de campanha
ALTER TABLE campaign_messages_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can access org campaign messages" ON campaign_messages_crmecoup;
CREATE POLICY "Users can access org campaign messages" ON campaign_messages_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- RLS para filtros de campanha
ALTER TABLE campaign_filters_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can access org campaign filters" ON campaign_filters_crmecoup;
CREATE POLICY "Users can access org campaign filters" ON campaign_filters_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- RLS para estatísticas de campanha
ALTER TABLE campaign_stats_crmecoup ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can access org campaign stats" ON campaign_stats_crmecoup;
CREATE POLICY "Users can access org campaign stats" ON campaign_stats_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- =======================
-- 4. TRIGGERS
-- =======================

-- Trigger para updated_at
DROP TRIGGER IF EXISTS update_campaigns_updated_at_crmecoup ON campaigns_crmecoup;
CREATE TRIGGER update_campaigns_updated_at_crmecoup
    BEFORE UPDATE ON campaigns_crmecoup
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column_crmecoup();

-- =======================
-- 5. FUNÇÕES AUXILIARES
-- =======================

-- Função para processar placeholders em templates
CREATE OR REPLACE FUNCTION process_message_template(
    template TEXT,
    contact_data JSONB
) RETURNS TEXT AS $$
DECLARE
    result TEXT := template;
    placeholder TEXT;
    value TEXT;
BEGIN
    -- Processar placeholders {{campo}}
    FOR placeholder IN SELECT unnest(regexp_split_to_array(template, '\{\{([^}]+)\}\}'))
    LOOP
        IF placeholder ~ '^\w+$' THEN
            value := contact_data->>placeholder;
            IF value IS NOT NULL THEN
                result := replace(result, '{{' || placeholder || '}}', value);
            ELSE
                result := replace(result, '{{' || placeholder || '}}', '');
            END IF;
        END IF;
    END LOOP;
    
    RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Função para obter contatos baseado em filtros de campanha
CREATE OR REPLACE FUNCTION get_campaign_contacts(
    campaign_id_param UUID
) RETURNS TABLE(contact_id UUID, contact_data JSONB) AS $$
DECLARE
    filter_record RECORD;
    contact_record RECORD;
    filter_config JSONB;
    sql_query TEXT;
BEGIN
    -- Buscar todos os filtros da campanha
    FOR filter_record IN 
        SELECT * FROM campaign_filters_crmecoup 
        WHERE campaign_id = campaign_id_param
    LOOP
        filter_config := filter_record.filter_config;
        
        -- Processar filtro por deals
        IF filter_record.filter_type = 'deals' THEN
            sql_query := '
                SELECT DISTINCT c.id as contact_id, 
                       jsonb_build_object(
                           ''name'', c.name,
                           ''phone'', c.phone,
                           ''email'', c.email,
                           ''attributes'', c.attributes_json
                       ) as contact_data
                FROM contacts_crmecoup c
                JOIN deals_crmecoup d ON d.contact_id = c.id
                WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = $1)
            ';
            
            -- Adicionar filtros de deal_ids específicos se especificado
            IF filter_config ? 'deal_ids' THEN
                sql_query := sql_query || ' AND d.id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'deal_ids'))), ',') || ']::uuid[])';
            END IF;
            
            -- Adicionar filtros de pipeline se especificado (fallback)
            IF filter_config ? 'pipeline_id' THEN
                sql_query := sql_query || ' AND d.pipeline_id = ' || quote_literal(filter_config->>'pipeline_id');
            END IF;
            
            -- Adicionar filtros de stage se especificado (fallback)
            IF filter_config ? 'stage_ids' THEN
                sql_query := sql_query || ' AND d.stage_id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT jsonb_array_elements_text(filter_config->'stage_ids')), ',') || ']::uuid[])';
            END IF;
            
            -- Adicionar filtro de data se especificado
            IF filter_config ? 'date_range' THEN
                IF filter_config->'date_range' ? 'start' THEN
                    sql_query := sql_query || ' AND d.created_at >= ' || quote_literal(filter_config->'date_range'->>'start') || '::date';
                END IF;
                IF filter_config->'date_range' ? 'end' THEN
                    sql_query := sql_query || ' AND d.created_at <= ' || quote_literal(filter_config->'date_range'->>'end') || '::date';
                END IF;
            END IF;
            
            -- Executar query e retornar resultados
            FOR contact_record IN EXECUTE sql_query USING campaign_id_param
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;
            
        -- Processar filtro por contatos específicos
        ELSIF filter_record.filter_type = 'contacts' THEN
            FOR contact_record IN
                SELECT c.id as contact_id,
                       jsonb_build_object(
                           'name', c.name,
                           'phone', c.phone,
                           'email', c.email,
                           'attributes', c.attributes_json
                       ) as contact_data
                FROM contacts_crmecoup c
                WHERE c.id = ANY((filter_config->'contact_ids')::uuid[])
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;
            
        -- Processar filtro por tags (futuro)
        ELSIF filter_record.filter_type = 'tags' THEN
            -- Implementar quando sistema de tags estiver pronto
            CONTINUE;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Função para atualizar estatísticas de campanha
CREATE OR REPLACE FUNCTION update_campaign_stats(
    campaign_id_param UUID,
    stat_type TEXT,
    increment INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
    current_date DATE := CURRENT_DATE;
    current_hour INTEGER := EXTRACT(hour FROM NOW());
BEGIN
    -- Inserir ou atualizar estatística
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
END;
$$ LANGUAGE plpgsql;

-- =======================
-- 6. COMENTÁRIOS
-- =======================

COMMENT ON TABLE campaigns_crmecoup IS 'Sistema de campanhas de marketing com envio em massa e delay configurável';
COMMENT ON TABLE campaign_messages_crmecoup IS 'Mensagens individuais de cada campanha com status de envio';
COMMENT ON TABLE campaign_filters_crmecoup IS 'Filtros para seleção de contatos em campanhas (deals, tags, custom)';
COMMENT ON TABLE campaign_stats_crmecoup IS 'Estatísticas detalhadas de campanhas por data/hora';

COMMENT ON FUNCTION process_message_template IS 'Processa placeholders {{campo}} em templates de mensagem';
COMMENT ON FUNCTION get_campaign_contacts IS 'Retorna contatos baseado nos filtros configurados da campanha';
COMMENT ON FUNCTION update_campaign_stats IS 'Atualiza estatísticas de campanha em tempo real';
