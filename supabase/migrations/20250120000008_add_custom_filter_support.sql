-- Atualizar função get_campaign_contacts para suportar filtro custom
-- Migration criada em: 2025-01-20
-- Descrição: Adiciona suporte ao filtro 'custom' que usa contact_ids para números customizados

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
        
        -- Processar filtro por deals/estágios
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
            
            -- PRIORIDADE: Filtrar por estágios selecionados (novo comportamento)
            IF filter_config ? 'stage_ids' AND jsonb_array_length(filter_config->'stage_ids') > 0 THEN
                sql_query := sql_query || ' AND d.stage_id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'stage_ids'))), ',') || ']::uuid[])';
                
                -- Pipeline obrigatório quando filtrando por estágios
                IF filter_config ? 'pipeline_id' THEN
                    sql_query := sql_query || ' AND d.pipeline_id = ' || quote_literal(filter_config->>'pipeline_id');
                END IF;
            
            -- FALLBACK: Filtrar por deal_ids específicos (compatibilidade com campanhas antigas)
            ELSIF filter_config ? 'deal_ids' AND jsonb_array_length(filter_config->'deal_ids') > 0 THEN
                sql_query := sql_query || ' AND d.id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'deal_ids'))), ',') || ']::uuid[])';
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
            
        -- Processar filtro customizado (números de telefone ou contact_ids)
        ELSIF filter_record.filter_type = 'custom' THEN
            -- Verificar se usa custom_phones (novo formato)
            IF filter_config ? 'custom_phones' THEN
                -- Para números customizados, buscar contatos existentes pelo telefone
                -- Usando DISTINCT ON para garantir apenas 1 contato por telefone
                FOR contact_record IN
                    SELECT DISTINCT ON (c.phone) c.id as contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) as contact_data
                    FROM contacts_crmecoup c
                    WHERE c.phone = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'custom_phones')))
                      AND c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                    ORDER BY c.phone, c.created_at DESC
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            -- Fallback para contact_ids (formato antigo - compatibilidade)
            ELSIF filter_config ? 'contact_ids' THEN
                FOR contact_record IN
                    SELECT c.id as contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) as contact_data
                    FROM contacts_crmecoup c
                    WHERE c.id = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'contact_ids'))::uuid[])
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            END IF;
            
        -- Processar filtro por tags (futuro)
        ELSIF filter_record.filter_type = 'tags' THEN
            -- Implementar quando sistema de tags estiver pronto
            CONTINUE;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Atualizar comentário da função
COMMENT ON FUNCTION get_campaign_contacts IS 'Retorna contatos baseado nos filtros configurados da campanha (deals, contacts, custom, tags)';

-- Adicionar índice para otimizar busca de contatos por telefone e org_id
CREATE INDEX IF NOT EXISTS idx_contacts_org_phone 
ON contacts_crmecoup(org_id, phone);

COMMENT ON INDEX idx_contacts_org_phone IS 'Índice para otimizar busca de contatos por telefone e organização';


