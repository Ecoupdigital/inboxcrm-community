# 🗄️ Banco de Dados e Esquemas - Sistema de Campanhas

## 📋 Visão Geral

Este documento detalha completamente a estrutura do banco de dados do sistema de campanhas, incluindo tabelas, relacionamentos, índices, funções, triggers e políticas de segurança.

---

## 🏗️ Arquitetura do Banco de Dados

### 📊 **Diagrama de Entidade-Relacionamento**

```mermaid
erDiagram
    %% Entidades Core
    ORGANIZATIONS ||--o{ CAMPAIGNS : "owns"
    ORGANIZATIONS ||--o{ CHANNELS : "has"
    ORGANIZATIONS ||--o{ CONTACTS : "manages"
    ORGANIZATIONS ||--o{ DEALS : "contains"
    
    %% Sistema de Campanhas
    CAMPAIGNS ||--o{ CAMPAIGN_MESSAGES : "has messages"
    CAMPAIGNS ||--o{ CAMPAIGN_FILTERS : "has filters"
    CAMPAIGNS ||--o{ CAMPAIGN_STATS : "has stats"
    CAMPAIGNS }o--|| CHANNELS : "uses"
    CAMPAIGNS }o--|| USERS : "created by"
    
    %% Relacionamentos de Mensagens
    CAMPAIGN_MESSAGES }o--|| CONTACTS : "sent to"
    CAMPAIGN_MESSAGES }o--|| CONVERSATIONS : "creates"
    
    %% Relacionamentos de Filtros
    CAMPAIGN_FILTERS }o--|| DEALS : "filters by"
    
    %% Relacionamentos de Estatísticas
    CAMPAIGN_STATS }o--|| CAMPAIGNS : "belongs to"
    
    %% Entidades Base
    ORGANIZATIONS {
        uuid id PK
        text name
        timestamptz created_at
        timestamptz updated_at
    }
    
    CHANNELS {
        uuid id PK
        uuid org_id FK
        text type
        text provider
        jsonb config_json
        boolean is_active
        timestamptz created_at
    }
    
    CONTACTS {
        uuid id PK
        uuid org_id FK
        text name
        text phone
        text email
        jsonb attributes_json
        timestamptz created_at
    }
    
    DEALS {
        uuid id PK
        uuid org_id FK
        uuid contact_id FK
        uuid pipeline_id FK
        uuid stage_id FK
        text title
        decimal value
        timestamptz created_at
    }
    
    CONVERSATIONS {
        uuid id PK
        uuid org_id FK
        uuid contact_id FK
        uuid channel_id FK
        text status
        timestamptz last_message_at
        timestamptz created_at
    }
    
    USERS {
        uuid id PK
        text email
        jsonb user_metadata
        timestamptz created_at
    }
    
    %% Tabelas de Campanhas
    CAMPAIGNS {
        uuid id PK
        uuid org_id FK
        text name
        text description
        text status
        uuid channel_id FK
        text message_template
        text media_url
        text media_type
        integer delay_min_seconds
        integer delay_max_seconds
        timestamptz scheduled_at
        timestamptz started_at
        timestamptz completed_at
        integer total_contacts
        integer sent_count
        integer failed_count
        integer delivered_count
        integer read_count
        integer replied_count
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    
    CAMPAIGN_MESSAGES {
        uuid id PK
        uuid campaign_id FK
        uuid contact_id FK
        text message_body
        text media_url
        text media_type
        text status
        timestamptz scheduled_at
        timestamptz sent_at
        text provider_message_id
        text error_message
        uuid conversation_id FK
        timestamptz created_at
    }
    
    CAMPAIGN_FILTERS {
        uuid id PK
        uuid campaign_id FK
        text filter_type
        jsonb filter_config
        timestamptz created_at
    }
    
    CAMPAIGN_STATS {
        uuid id PK
        uuid campaign_id FK
        date date
        integer hour
        integer sent_count
        integer delivered_count
        integer read_count
        integer replied_count
        integer failed_count
        timestamptz created_at
    }
```

---

## 📋 Tabelas Detalhadas

### 1. **campaigns_crmecoup** - Tabela Principal de Campanhas

#### **Estrutura Completa**
```sql
CREATE TABLE public.campaigns_crmecoup (
    -- Identificadores
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    
    -- Informações básicas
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
    delay_min_seconds INTEGER DEFAULT 5 CHECK (delay_min_seconds >= 1),
    delay_max_seconds INTEGER DEFAULT 15 CHECK (delay_max_seconds >= delay_min_seconds),
    
    -- Agendamento
    scheduled_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    
    -- Estatísticas (denormalizadas para performance)
    total_contacts INTEGER DEFAULT 0 CHECK (total_contacts >= 0),
    sent_count INTEGER DEFAULT 0 CHECK (sent_count >= 0),
    failed_count INTEGER DEFAULT 0 CHECK (failed_count >= 0),
    delivered_count INTEGER DEFAULT 0 CHECK (delivered_count >= 0),
    read_count INTEGER DEFAULT 0 CHECK (read_count >= 0),
    replied_count INTEGER DEFAULT 0 CHECK (replied_count >= 0),
    
    -- Metadados
    created_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

#### **Comentários e Documentação**
```sql
COMMENT ON TABLE campaigns_crmecoup IS 'Sistema de campanhas de marketing com envio em massa e delay configurável';
COMMENT ON COLUMN campaigns_crmecoup.id IS 'Identificador único da campanha';
COMMENT ON COLUMN campaigns_crmecoup.org_id IS 'Organização proprietária da campanha';
COMMENT ON COLUMN campaigns_crmecoup.name IS 'Nome da campanha';
COMMENT ON COLUMN campaigns_crmecoup.description IS 'Descrição opcional da campanha';
COMMENT ON COLUMN campaigns_crmecoup.status IS 'Status atual da campanha: draft, scheduled, running, paused, completed, cancelled';
COMMENT ON COLUMN campaigns_crmecoup.channel_id IS 'Canal de comunicação utilizado';
COMMENT ON COLUMN campaigns_crmecoup.message_template IS 'Template da mensagem com placeholders {{campo}}';
COMMENT ON COLUMN campaigns_crmecoup.media_url IS 'URL da mídia anexa (imagem, vídeo, documento, áudio)';
COMMENT ON COLUMN campaigns_crmecoup.media_type IS 'Tipo da mídia anexa';
COMMENT ON COLUMN campaigns_crmecoup.delay_min_seconds IS 'Delay mínimo entre envios em segundos';
COMMENT ON COLUMN campaigns_crmecoup.delay_max_seconds IS 'Delay máximo entre envios em segundos';
COMMENT ON COLUMN campaigns_crmecoup.scheduled_at IS 'Data e hora agendada para início da campanha';
COMMENT ON COLUMN campaigns_crmecoup.started_at IS 'Data e hora em que a campanha foi iniciada';
COMMENT ON COLUMN campaigns_crmecoup.completed_at IS 'Data e hora em que a campanha foi concluída';
COMMENT ON COLUMN campaigns_crmecoup.total_contacts IS 'Total de contatos que receberão a campanha';
COMMENT ON COLUMN campaigns_crmecoup.sent_count IS 'Número de mensagens enviadas';
COMMENT ON COLUMN campaigns_crmecoup.failed_count IS 'Número de mensagens que falharam';
COMMENT ON COLUMN campaigns_crmecoup.delivered_count IS 'Número de mensagens entregues';
COMMENT ON COLUMN campaigns_crmecoup.read_count IS 'Número de mensagens lidas';
COMMENT ON COLUMN campaigns_crmecoup.replied_count IS 'Número de mensagens respondidas';
COMMENT ON COLUMN campaigns_crmecoup.created_by IS 'Usuário que criou a campanha';
COMMENT ON COLUMN campaigns_crmecoup.created_at IS 'Data e hora de criação';
COMMENT ON COLUMN campaigns_crmecoup.updated_at IS 'Data e hora da última atualização';
```

---

### 2. **campaign_messages_crmecoup** - Mensagens Individuais

#### **Estrutura Completa**
```sql
CREATE TABLE public.campaign_messages_crmecoup (
    -- Identificadores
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
    
    -- Metadados
    created_at TIMESTAMPTZ DEFAULT now()
);
```

#### **Comentários e Documentação**
```sql
COMMENT ON TABLE campaign_messages_crmecoup IS 'Mensagens individuais de cada campanha com status de envio';
COMMENT ON COLUMN campaign_messages_crmecoup.id IS 'Identificador único da mensagem';
COMMENT ON COLUMN campaign_messages_crmecoup.campaign_id IS 'Campanha à qual a mensagem pertence';
COMMENT ON COLUMN campaign_messages_crmecoup.contact_id IS 'Contato que receberá a mensagem';
COMMENT ON COLUMN campaign_messages_crmecoup.message_body IS 'Conteúdo da mensagem processada com placeholders substituídos';
COMMENT ON COLUMN campaign_messages_crmecoup.media_url IS 'URL da mídia anexa à mensagem';
COMMENT ON COLUMN campaign_messages_crmecoup.media_type IS 'Tipo da mídia anexa';
COMMENT ON COLUMN campaign_messages_crmecoup.status IS 'Status atual do envio da mensagem';
COMMENT ON COLUMN campaign_messages_crmecoup.scheduled_at IS 'Data e hora agendada para envio';
COMMENT ON COLUMN campaign_messages_crmecoup.sent_at IS 'Data e hora em que foi enviada';
COMMENT ON COLUMN campaign_messages_crmecoup.provider_message_id IS 'ID da mensagem no provedor externo (UAZ API)';
COMMENT ON COLUMN campaign_messages_crmecoup.error_message IS 'Mensagem de erro em caso de falha';
COMMENT ON COLUMN campaign_messages_crmecoup.conversation_id IS 'Conversa criada ou associada à mensagem';
```

---

### 3. **campaign_filters_crmecoup** - Filtros de Segmentação

#### **Estrutura Completa**
```sql
CREATE TABLE public.campaign_filters_crmecoup (
    -- Identificadores
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE,
    
    -- Tipo de filtro
    filter_type TEXT NOT NULL CHECK (filter_type IN ('deals', 'contacts', 'tags', 'custom')),
    
    -- Configuração do filtro (JSONB para flexibilidade)
    filter_config JSONB NOT NULL DEFAULT '{}',
    
    -- Metadados
    created_at TIMESTAMPTZ DEFAULT now()
);
```

#### **Exemplos de filter_config**
```sql
-- Para filtro por deals específicos
{
  "deal_ids": ["uuid1", "uuid2", "uuid3"]
}

-- Para filtro por pipeline e estágios
{
  "pipeline_id": "uuid-pipeline",
  "stage_ids": ["uuid-stage1", "uuid-stage2"]
}

-- Para filtro por contatos específicos
{
  "contact_ids": ["uuid-contact1", "uuid-contact2"]
}

-- Para filtro por tags (futuro)
{
  "tags": ["vip", "hot_lead", "prospect"]
}

-- Para filtro customizado
{
  "sql_condition": "contacts_crmecoup.attributes_json->>'empresa' = 'Tech Corp'"
}

-- Para filtro por data
{
  "date_range": {
    "start": "2024-01-01",
    "end": "2024-12-31"
  }
}
```

#### **Comentários e Documentação**
```sql
COMMENT ON TABLE campaign_filters_crmecoup IS 'Filtros para seleção de contatos em campanhas (deals, tags, custom)';
COMMENT ON COLUMN campaign_filters_crmecoup.id IS 'Identificador único do filtro';
COMMENT ON COLUMN campaign_filters_crmecoup.campaign_id IS 'Campanha à qual o filtro pertence';
COMMENT ON COLUMN campaign_filters_crmecoup.filter_type IS 'Tipo do filtro: deals, contacts, tags, custom';
COMMENT ON COLUMN campaign_filters_crmecoup.filter_config IS 'Configuração específica do filtro em formato JSON';
```

---

### 4. **campaign_stats_crmecoup** - Estatísticas Detalhadas

#### **Estrutura Completa**
```sql
CREATE TABLE public.campaign_stats_crmecoup (
    -- Identificadores
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id) ON DELETE CASCADE,
    
    -- Período da estatística
    date DATE NOT NULL,
    hour INTEGER, -- 0-23, NULL para métricas diárias
    
    -- Contadores
    sent_count INTEGER DEFAULT 0 CHECK (sent_count >= 0),
    delivered_count INTEGER DEFAULT 0 CHECK (delivered_count >= 0),
    read_count INTEGER DEFAULT 0 CHECK (read_count >= 0),
    replied_count INTEGER DEFAULT 0 CHECK (replied_count >= 0),
    failed_count INTEGER DEFAULT 0 CHECK (failed_count >= 0),
    
    -- Metadados
    created_at TIMESTAMPTZ DEFAULT now(),
    
    -- Constraint de unicidade
    UNIQUE(campaign_id, date, hour)
);
```

#### **Comentários e Documentação**
```sql
COMMENT ON TABLE campaign_stats_crmecoup IS 'Estatísticas detalhadas de campanhas por data/hora';
COMMENT ON COLUMN campaign_stats_crmecoup.id IS 'Identificador único da estatística';
COMMENT ON COLUMN campaign_stats_crmecoup.campaign_id IS 'Campanha à qual a estatística pertence';
COMMENT ON COLUMN campaign_stats_crmecoup.date IS 'Data da estatística';
COMMENT ON COLUMN campaign_stats_crmecoup.hour IS 'Hora da estatística (0-23), NULL para métricas diárias';
COMMENT ON COLUMN campaign_stats_crmecoup.sent_count IS 'Número de mensagens enviadas no período';
COMMENT ON COLUMN campaign_stats_crmecoup.delivered_count IS 'Número de mensagens entregues no período';
COMMENT ON COLUMN campaign_stats_crmecoup.read_count IS 'Número de mensagens lidas no período';
COMMENT ON COLUMN campaign_stats_crmecoup.replied_count IS 'Número de mensagens respondidas no período';
COMMENT ON COLUMN campaign_stats_crmecoup.failed_count IS 'Número de mensagens que falharam no período';
```

---

## 🔍 Índices e Performance

### 1. **Índices Principais**

#### **Índices para campanhas**
```sql
-- Índice composto para consultas por organização e status
CREATE INDEX idx_campaigns_org_id_status ON campaigns_crmecoup(org_id, status);

-- Índice para consultas por usuário criador
CREATE INDEX idx_campaigns_created_by ON campaigns_crmecoup(created_by);

-- Índice para campanhas agendadas
CREATE INDEX idx_campaigns_scheduled_at ON campaigns_crmecoup(scheduled_at) 
WHERE scheduled_at IS NOT NULL;

-- Índice para consultas por canal
CREATE INDEX idx_campaigns_channel_id ON campaigns_crmecoup(channel_id);

-- Índice para ordenação por data de criação
CREATE INDEX idx_campaigns_created_at ON campaigns_crmecoup(created_at DESC);
```

#### **Índices para mensagens de campanha**
```sql
-- Índice para consultas por campanha
CREATE INDEX idx_campaign_messages_campaign_id ON campaign_messages_crmecoup(campaign_id);

-- Índice para consultas por contato
CREATE INDEX idx_campaign_messages_contact_id ON campaign_messages_crmecoup(contact_id);

-- Índice para consultas por status
CREATE INDEX idx_campaign_messages_status ON campaign_messages_crmecoup(status);

-- Índice para mensagens pendentes (processamento)
CREATE INDEX idx_campaign_messages_pending ON campaign_messages_crmecoup(scheduled_at) 
WHERE status = 'pending';

-- Índice para consultas por conversa
CREATE INDEX idx_campaign_messages_conversation_id ON campaign_messages_crmecoup(conversation_id);

-- Índice composto para processamento eficiente
CREATE INDEX idx_campaign_messages_campaign_status_scheduled ON campaign_messages_crmecoup(campaign_id, status, scheduled_at);
```

#### **Índices para filtros**
```sql
-- Índice para consultas por campanha
CREATE INDEX idx_campaign_filters_campaign_id ON campaign_filters_crmecoup(campaign_id);

-- Índice para consultas por tipo de filtro
CREATE INDEX idx_campaign_filters_type ON campaign_filters_crmecoup(filter_type);

-- Índice GIN para consultas JSONB
CREATE INDEX idx_campaign_filters_config ON campaign_filters_crmecoup USING GIN (filter_config);
```

#### **Índices para estatísticas**
```sql
-- Índice composto para consultas por campanha e data
CREATE INDEX idx_campaign_stats_campaign_date ON campaign_stats_crmecoup(campaign_id, date);

-- Índice para consultas por data
CREATE INDEX idx_campaign_stats_date ON campaign_stats_crmecoup(date);

-- Índice para consultas por hora
CREATE INDEX idx_campaign_stats_hour ON campaign_stats_crmecoup(hour) 
WHERE hour IS NOT NULL;
```

### 2. **Análise de Performance**

#### **Consultas Otimizadas**
```sql
-- Consulta principal de campanhas com estatísticas
EXPLAIN (ANALYZE, BUFFERS) 
SELECT 
    c.*,
    ch.type as channel_type,
    ch.provider as channel_provider,
    COALESCE(cs.sent_count, 0) as sent_count,
    COALESCE(cs.delivered_count, 0) as delivered_count,
    COALESCE(cs.read_count, 0) as read_count,
    COALESCE(cs.replied_count, 0) as replied_count,
    COALESCE(cs.failed_count, 0) as failed_count
FROM campaigns_crmecoup c
LEFT JOIN channels_crmecoup ch ON c.channel_id = ch.id
LEFT JOIN LATERAL (
    SELECT 
        SUM(sent_count) as sent_count,
        SUM(delivered_count) as delivered_count,
        SUM(read_count) as read_count,
        SUM(replied_count) as replied_count,
        SUM(failed_count) as failed_count
    FROM campaign_stats_crmecoup cs
    WHERE cs.campaign_id = c.id
) cs ON true
WHERE c.org_id = $1
ORDER BY c.created_at DESC
LIMIT 50;
```

---

## 🔧 Funções e Procedures

### 1. **process_message_template** - Processamento de Placeholders

```sql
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

-- Exemplo de uso
SELECT process_message_template(
    'Olá {{name}}, sua empresa {{company}} tem interesse em nossos serviços?',
    '{"name": "João Silva", "company": "Tech Corp"}'::jsonb
);
-- Resultado: "Olá João Silva, sua empresa Tech Corp tem interesse em nossos serviços?"
```

### 2. **get_campaign_contacts** - Busca de Contatos por Filtros

```sql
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
            
            -- Adicionar filtros específicos
            IF filter_config ? 'deal_ids' THEN
                sql_query := sql_query || ' AND d.id = ANY(ARRAY[' || 
                    array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'deal_ids'))), ',') || 
                    ']::uuid[])';
            END IF;
            
            -- Executar query e retornar resultados
            FOR contact_record IN EXECUTE sql_query USING campaign_id_param
            LOOP
                contact_id := contact_record.contact_id;
                contact_data := contact_record.contact_data;
                RETURN NEXT;
            END LOOP;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;
```

### 3. **update_campaign_stats** - Atualização de Estatísticas

```sql
CREATE OR REPLACE FUNCTION update_campaign_stats(
    campaign_id_param UUID,
    stat_type TEXT,
    increment INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
    current_date DATE := CURRENT_DATE;
    current_hour INTEGER := EXTRACT(hour FROM NOW());
BEGIN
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
END;
$$ LANGUAGE plpgsql;
```

### 4. **calculate_campaign_metrics** - Cálculo de Métricas

```sql
CREATE OR REPLACE FUNCTION calculate_campaign_metrics(
    campaign_id_param UUID
) RETURNS TABLE(
    total_contacts BIGINT,
    sent_count BIGINT,
    delivered_count BIGINT,
    read_count BIGINT,
    replied_count BIGINT,
    failed_count BIGINT,
    delivery_rate NUMERIC,
    read_rate NUMERIC,
    reply_rate NUMERIC,
    error_rate NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        c.total_contacts,
        c.sent_count,
        c.delivered_count,
        c.read_count,
        c.replied_count,
        c.failed_count,
        CASE 
            WHEN c.sent_count > 0 THEN ROUND((c.delivered_count::NUMERIC / c.sent_count::NUMERIC) * 100, 2)
            ELSE 0 
        END as delivery_rate,
        CASE 
            WHEN c.delivered_count > 0 THEN ROUND((c.read_count::NUMERIC / c.delivered_count::NUMERIC) * 100, 2)
            ELSE 0 
        END as read_rate,
        CASE 
            WHEN c.delivered_count > 0 THEN ROUND((c.replied_count::NUMERIC / c.delivered_count::NUMERIC) * 100, 2)
            ELSE 0 
        END as reply_rate,
        CASE 
            WHEN c.sent_count > 0 THEN ROUND((c.failed_count::NUMERIC / c.sent_count::NUMERIC) * 100, 2)
            ELSE 0 
        END as error_rate
    FROM campaigns_crmecoup c
    WHERE c.id = campaign_id_param;
END;
$$ LANGUAGE plpgsql;
```

---

## 🔒 Segurança e RLS

### 1. **Row Level Security (RLS)**

#### **Políticas para campanhas**
```sql
-- Habilitar RLS
ALTER TABLE campaigns_crmecoup ENABLE ROW LEVEL SECURITY;

-- Política de acesso baseada em organização
DROP POLICY IF EXISTS "Users can access org campaigns" ON campaigns_crmecoup;
CREATE POLICY "Users can access org campaigns" ON campaigns_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
```

#### **Políticas para mensagens de campanha**
```sql
-- Habilitar RLS
ALTER TABLE campaign_messages_crmecoup ENABLE ROW LEVEL SECURITY;

-- Política de acesso baseada na campanha
DROP POLICY IF EXISTS "Users can access org campaign messages" ON campaign_messages_crmecoup;
CREATE POLICY "Users can access org campaign messages" ON campaign_messages_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);
```

#### **Políticas para filtros de campanha**
```sql
-- Habilitar RLS
ALTER TABLE campaign_filters_crmecoup ENABLE ROW LEVEL SECURITY;

-- Política de acesso baseada na campanha
DROP POLICY IF EXISTS "Users can access org campaign filters" ON campaign_filters_crmecoup;
CREATE POLICY "Users can access org campaign filters" ON campaign_filters_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);
```

#### **Políticas para estatísticas de campanha**
```sql
-- Habilitar RLS
ALTER TABLE campaign_stats_crmecoup ENABLE ROW LEVEL SECURITY;

-- Política de acesso baseada na campanha
DROP POLICY IF EXISTS "Users can access org campaign stats" ON campaign_stats_crmecoup;
CREATE POLICY "Users can access org campaign stats" ON campaign_stats_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);
```

### 2. **Função de Verificação de Acesso**

```sql
-- Função para verificar acesso à organização
CREATE OR REPLACE FUNCTION user_has_org_access_crmecoup(
    user_id UUID,
    org_id UUID
) RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 
        FROM memberships_crmecoup 
        WHERE user_id = $1 
        AND org_id = $2
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

---

## ⚡ Triggers e Automação

### 1. **Trigger de updated_at**

```sql
-- Função para atualizar updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column_crmecoup()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para campanhas
DROP TRIGGER IF EXISTS update_campaigns_updated_at_crmecoup ON campaigns_crmecoup;
CREATE TRIGGER update_campaigns_updated_at_crmecoup
    BEFORE UPDATE ON campaigns_crmecoup
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column_crmecoup();
```

### 2. **Trigger de Atualização de Estatísticas**

```sql
-- Trigger para atualizar estatísticas quando mensagem é atualizada
CREATE OR REPLACE FUNCTION update_campaign_stats_trigger()
RETURNS TRIGGER AS $$
DECLARE
    campaign_id UUID;
    stat_type TEXT;
BEGIN
    -- Obter campaign_id da mensagem
    campaign_id := NEW.campaign_id;
    
    -- Determinar tipo de estatística baseado no status
    IF OLD.status != NEW.status THEN
        CASE NEW.status
            WHEN 'sent' THEN
                stat_type := 'sent';
            WHEN 'delivered' THEN
                stat_type := 'delivered';
            WHEN 'read' THEN
                stat_type := 'read';
            WHEN 'failed' THEN
                stat_type := 'failed';
            ELSE
                RETURN NEW;
        END CASE;
        
        -- Atualizar estatísticas
        PERFORM update_campaign_stats(campaign_id, stat_type, 1);
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Aplicar trigger
DROP TRIGGER IF EXISTS update_campaign_stats_on_message_update ON campaign_messages_crmecoup;
CREATE TRIGGER update_campaign_stats_on_message_update
    AFTER UPDATE ON campaign_messages_crmecoup
    FOR EACH ROW EXECUTE FUNCTION update_campaign_stats_trigger();
```

---

## 📊 Views e Consultas Úteis

### 1. **View de Campanhas com Métricas**

```sql
CREATE OR REPLACE VIEW campaigns_with_metrics AS
SELECT 
    c.*,
    ch.type as channel_type,
    ch.provider as channel_provider,
    ch.is_active as channel_active,
    u.email as created_by_email,
    -- Métricas calculadas
    CASE 
        WHEN c.sent_count > 0 THEN ROUND((c.delivered_count::NUMERIC / c.sent_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as delivery_rate,
    CASE 
        WHEN c.delivered_count > 0 THEN ROUND((c.read_count::NUMERIC / c.delivered_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as read_rate,
    CASE 
        WHEN c.delivered_count > 0 THEN ROUND((c.replied_count::NUMERIC / c.delivered_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as reply_rate,
    CASE 
        WHEN c.sent_count > 0 THEN ROUND((c.failed_count::NUMERIC / c.sent_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as error_rate
FROM campaigns_crmecoup c
LEFT JOIN channels_crmecoup ch ON c.channel_id = ch.id
LEFT JOIN auth.users u ON c.created_by = u.id;
```

### 2. **View de Estatísticas por Período**

```sql
CREATE OR REPLACE VIEW campaign_stats_by_period AS
SELECT 
    cs.campaign_id,
    c.name as campaign_name,
    cs.date,
    cs.hour,
    cs.sent_count,
    cs.delivered_count,
    cs.read_count,
    cs.replied_count,
    cs.failed_count,
    -- Métricas por período
    CASE 
        WHEN cs.sent_count > 0 THEN ROUND((cs.delivered_count::NUMERIC / cs.sent_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as delivery_rate,
    CASE 
        WHEN cs.delivered_count > 0 THEN ROUND((cs.read_count::NUMERIC / cs.delivered_count::NUMERIC) * 100, 2)
        ELSE 0 
    END as read_rate
FROM campaign_stats_crmecoup cs
JOIN campaigns_crmecoup c ON cs.campaign_id = c.id
ORDER BY cs.date DESC, cs.hour DESC;
```

### 3. **Consultas de Performance**

```sql
-- Top 10 campanhas por engajamento
SELECT 
    name,
    sent_count,
    read_count,
    replied_count,
    ROUND((read_count::NUMERIC / NULLIF(sent_count, 0)) * 100, 2) as read_rate,
    ROUND((replied_count::NUMERIC / NULLIF(sent_count, 0)) * 100, 2) as reply_rate
FROM campaigns_with_metrics
WHERE status = 'completed'
ORDER BY reply_rate DESC
LIMIT 10;

-- Campanhas com maior taxa de erro
SELECT 
    name,
    sent_count,
    failed_count,
    ROUND((failed_count::NUMERIC / NULLIF(sent_count, 0)) * 100, 2) as error_rate
FROM campaigns_with_metrics
WHERE sent_count > 0
ORDER BY error_rate DESC
LIMIT 10;

-- Estatísticas por canal
SELECT 
    channel_type,
    channel_provider,
    COUNT(*) as total_campaigns,
    SUM(sent_count) as total_sent,
    AVG(delivery_rate) as avg_delivery_rate,
    AVG(read_rate) as avg_read_rate,
    AVG(reply_rate) as avg_reply_rate
FROM campaigns_with_metrics
WHERE status = 'completed'
GROUP BY channel_type, channel_provider
ORDER BY total_sent DESC;
```

---

## 🧹 Manutenção e Limpeza

### 1. **Limpeza de Dados Antigos**

```sql
-- Limpar estatísticas antigas (manter apenas últimos 6 meses)
DELETE FROM campaign_stats_crmecoup 
WHERE date < CURRENT_DATE - INTERVAL '6 months';

-- Limpar mensagens de campanhas concluídas há mais de 1 ano
DELETE FROM campaign_messages_crmecoup 
WHERE campaign_id IN (
    SELECT id FROM campaigns_crmecoup 
    WHERE status = 'completed' 
    AND completed_at < CURRENT_DATE - INTERVAL '1 year'
);

-- Limpar campanhas canceladas há mais de 6 meses
DELETE FROM campaigns_crmecoup 
WHERE status = 'cancelled' 
AND updated_at < CURRENT_DATE - INTERVAL '6 months';
```

### 2. **Análise de Espaço**

```sql
-- Tamanho das tabelas
SELECT 
    schemaname,
    tablename,
    pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) as size
FROM pg_tables 
WHERE schemaname = 'public' 
AND tablename LIKE '%campaign%'
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC;

-- Índices não utilizados
SELECT 
    schemaname,
    tablename,
    indexname,
    idx_scan,
    idx_tup_read,
    idx_tup_fetch
FROM pg_stat_user_indexes 
WHERE schemaname = 'public' 
AND tablename LIKE '%campaign%'
AND idx_scan = 0
ORDER BY tablename, indexname;
```

---

## 📈 Monitoramento e Alertas

### 1. **Consultas de Monitoramento**

```sql
-- Campanhas com problemas
SELECT 
    name,
    status,
    sent_count,
    failed_count,
    ROUND((failed_count::NUMERIC / NULLIF(sent_count, 0)) * 100, 2) as error_rate,
    created_at
FROM campaigns_with_metrics
WHERE status = 'running' 
AND failed_count > (sent_count * 0.1) -- Mais de 10% de erro
ORDER BY error_rate DESC;

-- Campanhas travadas (running há mais de 24h)
SELECT 
    name,
    status,
    started_at,
    EXTRACT(EPOCH FROM (NOW() - started_at))/3600 as hours_running
FROM campaigns_crmecoup
WHERE status = 'running' 
AND started_at < NOW() - INTERVAL '24 hours'
ORDER BY hours_running DESC;

-- Performance de consultas
SELECT 
    query,
    calls,
    total_time,
    mean_time,
    rows
FROM pg_stat_statements 
WHERE query LIKE '%campaign%'
ORDER BY total_time DESC
LIMIT 10;
```

---

*Documentação do banco de dados atualizada em: Janeiro 2025*
*Versão do esquema: 1.0.0*
