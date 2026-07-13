-- Fase 73-002: get_campaign_contacts com branches tags + custom_field implementados.
-- Preserva 100% dos branches deals/contacts/custom existentes (backward-compat).
-- Branch 'tags' antes fazia CONTINUE (stub). Agora: JOIN contact_tags_crmecoup com match any|all.
-- Branch 'custom_field' antes nao existia. Agora: filtro em attributes_json.
-- Adiciona 'custom_field' ao CHECK constraint de campaign_filters_crmecoup.

ALTER TABLE campaign_filters_crmecoup
  DROP CONSTRAINT IF EXISTS campaign_filters_crmecoup_filter_type_check;
ALTER TABLE campaign_filters_crmecoup
  ADD CONSTRAINT campaign_filters_crmecoup_filter_type_check
  CHECK (filter_type = ANY (ARRAY['deals'::text, 'contacts'::text, 'tags'::text, 'custom'::text, 'custom_field'::text]));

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

        -- Processar filtro por deals/estagios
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

            -- PRIORIDADE: Filtrar por estagios selecionados (novo comportamento)
            IF filter_config ? 'stage_ids' AND jsonb_array_length(filter_config->'stage_ids') > 0 THEN
                sql_query := sql_query || ' AND d.stage_id = ANY(ARRAY[' || array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'stage_ids'))), ',') || ']::uuid[])';

                -- Pipeline obrigatorio quando filtrando por estagios
                IF filter_config ? 'pipeline_id' THEN
                    sql_query := sql_query || ' AND d.pipeline_id = ' || quote_literal(filter_config->>'pipeline_id');
                END IF;

            -- FALLBACK: Filtrar por deal_ids especificos (compatibilidade com campanhas antigas)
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

        -- Processar filtro por contatos especificos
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
                WHERE c.id = ANY(ARRAY(SELECT jsonb_array_elements_text(filter_config->'contact_ids'))::uuid[])
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;

        -- Processar filtro customizado (numeros de telefone ou contact_ids)
        ELSIF filter_record.filter_type = 'custom' THEN
            -- Verificar se usa custom_phones (novo formato)
            IF filter_config ? 'custom_phones' THEN
                -- Para numeros customizados, buscar contatos existentes pelo telefone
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

        -- Processar filtro por tags (implementado - antes era stub CONTINUE)
        -- filter_config: { "tag_ids": ["uuid",...], "match": "any"|"all" }
        ELSIF filter_record.filter_type = 'tags' THEN
            IF filter_config ? 'tag_ids' AND jsonb_array_length(filter_config->'tag_ids') > 0 THEN
                IF COALESCE(filter_config->>'match', 'any') = 'all' THEN
                    -- Contato precisa ter TODAS as tags especificadas
                    FOR contact_record IN
                        SELECT c.id AS contact_id,
                               jsonb_build_object(
                                   'name', c.name,
                                   'phone', c.phone,
                                   'email', c.email,
                                   'attributes', c.attributes_json
                               ) AS contact_data
                        FROM contacts_crmecoup c
                        WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                          AND (
                            SELECT COUNT(DISTINCT ct.tag_id)
                            FROM contact_tags_crmecoup ct
                            WHERE ct.contact_id = c.id
                              AND ct.tag_id = ANY(
                                ARRAY(SELECT jsonb_array_elements_text(filter_config->'tag_ids'))::uuid[]
                              )
                          ) = jsonb_array_length(filter_config->'tag_ids')
                    LOOP
                        contact_id := contact_record.contact_id;
                        contact_data := contact_record.contact_data;
                        RETURN NEXT;
                    END LOOP;
                ELSE
                    -- match=any: contato com pelo menos uma das tags
                    FOR contact_record IN
                        SELECT DISTINCT c.id AS contact_id,
                               jsonb_build_object(
                                   'name', c.name,
                                   'phone', c.phone,
                                   'email', c.email,
                                   'attributes', c.attributes_json
                               ) AS contact_data
                        FROM contacts_crmecoup c
                        JOIN contact_tags_crmecoup ct ON ct.contact_id = c.id
                        WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                          AND ct.tag_id = ANY(
                            ARRAY(SELECT jsonb_array_elements_text(filter_config->'tag_ids'))::uuid[]
                          )
                    LOOP
                        contact_id := contact_record.contact_id;
                        contact_data := contact_record.contact_data;
                        RETURN NEXT;
                    END LOOP;
                END IF;
            END IF;

        -- Processar filtro por campo customizado (implementado - antes era stub CONTINUE)
        -- filter_config: { "field": "company", "op": "eq"|"contains", "value": "X" }
        ELSIF filter_record.filter_type = 'custom_field' THEN
            IF filter_config ? 'field' AND filter_config ? 'value' THEN
                FOR contact_record IN
                    SELECT c.id AS contact_id,
                           jsonb_build_object(
                               'name', c.name,
                               'phone', c.phone,
                               'email', c.email,
                               'attributes', c.attributes_json
                           ) AS contact_data
                    FROM contacts_crmecoup c
                    WHERE c.org_id = (SELECT org_id FROM campaigns_crmecoup WHERE id = campaign_id_param)
                      AND CASE COALESCE(filter_config->>'op', 'eq')
                            WHEN 'contains' THEN
                              (c.attributes_json->>(filter_config->>'field')) ILIKE
                                '%' || (filter_config->>'value') || '%'
                            ELSE
                              (c.attributes_json->>(filter_config->>'field')) =
                                (filter_config->>'value')
                          END
                LOOP
                    contact_id := contact_record.contact_id;
                    contact_data := contact_record.contact_data;
                    RETURN NEXT;
                END LOOP;
            END IF;

        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION get_campaign_contacts IS
  'Retorna contatos baseado nos filtros configurados da campanha. '
  'Branches: deals (stage_ids|deal_ids+date_range), contacts (contact_ids), '
  'custom (custom_phones|contact_ids), tags (tag_ids+match:any|all), '
  'custom_field (field+op:eq|contains+value). '
  'Fase 73-002: tags e custom_field implementados (antes stub CONTINUE).';
