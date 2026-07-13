# 🗄️ Esquema do Banco de Dados - InboxCRM Deal Flow

## 📋 Visão Geral

O banco de dados do InboxCRM utiliza **PostgreSQL** via **Supabase** com uma arquitetura multi-tenant baseada em organizações. Todas as tabelas implementam **Row Level Security (RLS)** para garantir isolamento completo dos dados entre organizações.

---

## 🏗️ Arquitetura do Banco

```mermaid
erDiagram
    %% Entidades Core
    ORGANIZATIONS ||--o{ MEMBERSHIPS : "has members"
    ORGANIZATIONS ||--o{ CHANNELS : "owns"
    ORGANIZATIONS ||--o{ CONTACTS : "manages"
    ORGANIZATIONS ||--o{ PIPELINES : "uses"
    ORGANIZATIONS ||--o{ TAGS : "creates"
    ORGANIZATIONS ||--o{ ACTIVITIES : "logs"
    
    %% Sistema de Permissões
    ORGANIZATIONS ||--o{ USER_ROLES : "defines roles"
    ORGANIZATIONS ||--o{ PERMISSIONS : "has permissions"
    ORGANIZATIONS ||--o{ PROFILES : "manages profiles"
    USER_ROLES ||--o{ ROLE_PERMISSIONS : "has permissions"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "granted to roles"
    PERMISSIONS ||--o{ USER_PERMISSIONS : "granted to users"
    MEMBERSHIPS ||--o{ USER_PERMISSIONS : "has custom permissions"
    MEMBERSHIPS }o--|| USER_ROLES : "assigned role"
    MEMBERSHIPS ||--|| PROFILES : "has profile"
    
    %% Relacionamentos de Usuários
    MEMBERSHIPS }o--|| AUTH_USERS : "belongs to"
    
    %% Fluxo de Comunicação
    CHANNELS ||--o{ CONVERSATIONS : "receives"
    CONTACTS ||--o{ CONVERSATIONS : "participates in"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    
    %% Sistema CRM
    PIPELINES ||--o{ STAGES : "contains"
    STAGES ||--o{ DEALS : "holds"
    CONTACTS ||--o{ DEALS : "related to"
    CONVERSATIONS ||--o| DEALS : "may generate"
    
    %% Sistema de Tags
    TAGS ||--o{ CONVERSATION_TAGS : "applied to"
    TAGS ||--o{ DEAL_TAGS : "applied to"
    CONVERSATIONS ||--o{ CONVERSATION_TAGS : "has"
    DEALS ||--o{ DEAL_TAGS : "has"
    
    %% Automação
    ORGANIZATIONS ||--o{ CRM_RULES : "defines"
    ORGANIZATIONS ||--o{ SLA_POLICIES : "sets"
    STAGES ||--o{ SLA_POLICIES : "has policies"
    STAGES ||--o{ CRM_RULES : "target of"
```

---

## 📊 Tabelas Principais

### 🔐 Sistema de Permissões

#### `user_roles_crmecoup`
Definição de roles/funções do sistema.
```sql
CREATE TABLE user_roles_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name VARCHAR(50) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    description TEXT,
    is_system BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(org_id, name)
);
```

#### `permissions_crmecoup`
Catálogo de permissões granulares.
```sql
CREATE TABLE permissions_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(150) NOT NULL,
    description TEXT,
    category VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### `role_permissions_crmecoup`
Associação entre roles e permissões.
```sql
CREATE TABLE role_permissions_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id UUID NOT NULL REFERENCES user_roles_crmecoup(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions_crmecoup(id) ON DELETE CASCADE,
    granted_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(role_id, permission_id)
);
```

#### `user_permissions_crmecoup`
Permissões específicas por usuário (sobrescreve role).
```sql
CREATE TABLE user_permissions_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions_crmecoup(id) ON DELETE CASCADE,
    granted BOOLEAN NOT NULL DEFAULT true,
    granted_by UUID,
    granted_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, org_id, permission_id)
);
```

#### `profiles_crmecoup`
Perfis de usuários com informações personalizadas.
```sql
CREATE TABLE profiles_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    nome VARCHAR(255),
    nome_usuario VARCHAR(100),
    email VARCHAR(255),
    telefone VARCHAR(20),
    cargo VARCHAR(100),
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, org_id)
);
```

### 📋 Tabelas Core

### 🏢 `organizations_crmecoup`
**Propósito**: Entidade raiz do multi-tenancy - representa empresas/organizações

```sql
CREATE TABLE public.organizations_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Características**:
- ✅ Chave primária UUID para segurança
- ✅ Trigger automático para `updated_at`
- ✅ RLS habilitado
- ✅ Trigger para setup inicial de dados CRM

**Relacionamentos**:
- → `memberships_crmecoup` (1:N) - Membros da organização
- → `channels_crmecoup` (1:N) - Canais de comunicação
- → `contacts_crmecoup` (1:N) - Base de contatos
- → `pipelines_crmecoup` (1:N) - Pipelines de vendas

---

### 👥 `memberships_crmecoup`
**Propósito**: Relaciona usuários com organizações e define permissões

```sql
CREATE TABLE public.memberships_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    user_id UUID NOT NULL, -- Referência para auth.users
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'agent', 'viewer')) DEFAULT 'agent',
    custom_role_id UUID REFERENCES user_roles_crmecoup(id), -- Role personalizado (opcional)
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(org_id, user_id) -- Um usuário por organização
);
```

**Roles Disponíveis**:
| Role | Permissões |
|------|------------|
| `owner` | Acesso total, incluindo billing e configurações |
| `admin` | Gerenciamento completo exceto billing |
| `agent` | Acesso a conversas, contatos e deals atribuídos |
| `viewer` | Apenas visualização de dados |

**Índices**:
```sql
CREATE INDEX idx_memberships_user_id_crmecoup ON memberships_crmecoup(user_id);
CREATE INDEX idx_memberships_org_id_crmecoup ON memberships_crmecoup(org_id);
```

---

### 📞 `channels_crmecoup`
**Propósito**: Canais de comunicação (WhatsApp, Email, Instagram, etc.)

```sql
CREATE TABLE public.channels_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('whatsapp', 'email', 'ig', 'webchat')),
    provider TEXT NOT NULL, -- 'UazAPI', 'Twilio', 'SendGrid', etc.
    config_json JSONB DEFAULT '{}',
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Configurações por Provedor**:
```json
// UazAPI (WhatsApp)
{
  "token": "api_key_here",
  "base_url": "https://api.uazapi.com",
  "instance_name": "my_instance",
  "webhook_url": "https://myapp.supabase.co/functions/v1/uazapi-webhook"
}

// Email (SMTP)
{
  "host": "smtp.gmail.com",
  "port": 587,
  "username": "user@gmail.com",
  "password": "app_password",
  "from_name": "Minha Empresa"
}
```

---

### 👤 `contacts_crmecoup`
**Propósito**: Base de contatos/clientes da organização

```sql
CREATE TABLE public.contacts_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT,
    phone TEXT,
    email TEXT,
    external_id TEXT, -- ID em sistema externo
    attributes_json JSONB DEFAULT '{}', -- Campos customizados
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Campos Customizados (attributes_json)**:
```json
{
  "empresa": "Tech Corp",
  "cargo": "CTO",
  "fonte": "website",
  "tags": ["vip", "hot_lead"],
  "notas": "Interessado em solução enterprise"
}
```

**Índices para Performance**:
```sql
CREATE INDEX idx_contacts_email_crmecoup ON contacts_crmecoup(email);
CREATE INDEX idx_contacts_phone_crmecoup ON contacts_crmecoup(phone);
```

---

### 💬 `conversations_crmecoup`
**Propósito**: Conversas entre a organização e contatos

```sql
CREATE TABLE public.conversations_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL REFERENCES channels_crmecoup(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'open' CHECK (status IN ('open', 'closed', 'assigned')),
    assignee_id UUID, -- Referência para auth.users
    last_message_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Status da Conversa**:
- `open`: Conversa ativa, não atribuída
- `assigned`: Atribuída a um agente específico
- `closed`: Conversa finalizada

**Índice para Ordenação**:
```sql
CREATE INDEX idx_conversations_last_message_at_crmecoup 
ON conversations_crmecoup(last_message_at DESC);
```

---

### 📨 `messages_crmecoup`
**Propósito**: Mensagens individuais dentro das conversas

```sql
CREATE TABLE public.messages_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations_crmecoup(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    body TEXT NOT NULL,
    media_url TEXT, -- URL para arquivos de mídia
    provider_message_id TEXT, -- ID da mensagem no provedor externo
    status TEXT DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'read', 'failed')),
    error_json JSONB, -- Detalhes de erro se status = 'failed'
    created_at TIMESTAMPTZ DEFAULT now()
);
```

**Status de Mensagem**:
- `queued`: Aguardando envio
- `sent`: Enviada pelo provedor
- `delivered`: Entregue ao destinatário
- `read`: Lida pelo destinatário
- `failed`: Falha no envio

**Real-time Habilitado**:
```sql
ALTER PUBLICATION supabase_realtime ADD TABLE messages_crmecoup;
ALTER TABLE messages_crmecoup REPLICA IDENTITY FULL;
```

---

### 🔄 `pipelines_crmecoup`
**Propósito**: Pipelines de vendas da organização

```sql
CREATE TABLE public.pipelines_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Pipeline Padrão**:
- Cada organização pode ter múltiplos pipelines
- Apenas um pode ser marcado como `is_default`
- Setup automático cria "Pipeline Principal"

---

### 📊 `stages_crmecoup`
**Propósito**: Estágios dentro dos pipelines

```sql
CREATE TABLE public.stages_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    pipeline_id UUID NOT NULL REFERENCES pipelines_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Estágios Padrão**:
1. **Leads** (position: 0) - Novos leads
2. **Qualificação** (position: 1) - Leads qualificados
3. **Proposta** (position: 2) - Proposta enviada
4. **Negociação** (position: 3) - Em negociação
5. **Fechado** (position: 4) - Deal finalizado

---

### 💼 `deals_crmecoup`
**Propósito**: Oportunidades de venda no pipeline

```sql
CREATE TABLE public.deals_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    pipeline_id UUID NOT NULL REFERENCES pipelines_crmecoup(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES stages_crmecoup(id) ON DELETE CASCADE,
    contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES conversations_crmecoup(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    value NUMERIC, -- Valor monetário do deal
    intent TEXT, -- Intenção/descrição do cliente
    assignee_id UUID, -- Responsável pelo deal
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Relacionamentos Importantes**:
- Um deal pode ser criado a partir de uma conversa
- Um contato pode ter múltiplos deals
- Deals movem-se entre estágios via drag & drop

**Índices para Performance**:
```sql
CREATE INDEX idx_deals_stage_id_crmecoup ON deals_crmecoup(stage_id);
CREATE INDEX idx_deals_assignee_id_crmecoup ON deals_crmecoup(assignee_id);
```

---

## 🏷️ Sistema de Tags

### `tags_crmecoup`
```sql
CREATE TABLE public.tags_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#3b82f6',
    created_at TIMESTAMPTZ DEFAULT now()
);
```

### `conversation_tags_crmecoup` & `deal_tags_crmecoup`
```sql
-- Tags para conversas
CREATE TABLE public.conversation_tags_crmecoup (
    conversation_id UUID NOT NULL REFERENCES conversations_crmecoup(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES tags_crmecoup(id) ON DELETE CASCADE,
    PRIMARY KEY (conversation_id, tag_id)
);

-- Tags para deals
CREATE TABLE public.deal_tags_crmecoup (
    deal_id UUID NOT NULL REFERENCES deals_crmecoup(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES tags_crmecoup(id) ON DELETE CASCADE,
    PRIMARY KEY (deal_id, tag_id)
);
```

---

## 🤖 Sistema de Automação

### `crm_rules_crmecoup`
**Propósito**: Regras de automação do CRM

```sql
CREATE TABLE public.crm_rules_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    if_tag TEXT, -- Se conversa tem esta tag
    if_intent TEXT, -- Se deal tem esta intenção
    then_stage_id UUID NOT NULL REFERENCES stages_crmecoup(id) ON DELETE CASCADE,
    then_assign_user_id UUID, -- Atribuir a este usuário
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

**Exemplo de Regra**:
```sql
-- Se conversa tem tag "hot_lead", mover deal para estágio "Qualificação"
INSERT INTO crm_rules_crmecoup (org_id, if_tag, then_stage_id, active)
VALUES ('org-uuid', 'hot_lead', 'qualification-stage-uuid', true);
```

### `sla_policies_crmecoup`
**Propósito**: Políticas de SLA por estágio

```sql
CREATE TABLE public.sla_policies_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    stage_id UUID NOT NULL REFERENCES stages_crmecoup(id) ON DELETE CASCADE,
    response_minutes INTEGER NOT NULL, -- Tempo de resposta em minutos
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
```

---

## 📋 Sistema de Atividades

### `activities_crmecoup`
**Propósito**: Log de atividades da organização

```sql
CREATE TABLE public.activities_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id) ON DELETE CASCADE,
    type TEXT NOT NULL, -- 'deal_created', 'message_sent', etc.
    payload_json JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT now()
);
```

**Tipos de Atividade**:
```json
// Deal criado
{
  "type": "deal_created",
  "payload_json": {
    "deal_id": "uuid",
    "deal_title": "Nova Oportunidade",
    "contact_name": "João Silva",
    "value": 50000,
    "user_id": "uuid"
  }
}

// Mensagem enviada
{
  "type": "message_sent",
  "payload_json": {
    "conversation_id": "uuid",
    "contact_name": "Maria Santos",
    "channel_type": "whatsapp",
    "user_id": "uuid"
  }
}
```

---

## 🔐 Row Level Security (RLS)

### Função de Verificação de Acesso
```sql
CREATE OR REPLACE FUNCTION public.user_has_org_access_crmecoup(user_id UUID, org_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships_crmecoup
    WHERE memberships_crmecoup.user_id = user_has_org_access_crmecoup.user_id
    AND memberships_crmecoup.org_id = user_has_org_access_crmecoup.org_id
  );
$$;
```

### Políticas RLS Aplicadas
```sql
-- Política padrão para todas as tabelas organizacionais
CREATE POLICY "Users can access org data" ON {table_name}
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- Política especial para mensagens (via conversa)
CREATE POLICY "Users can access conversation messages" ON messages_crmecoup
FOR ALL USING (
    EXISTS (
        SELECT 1 FROM public.conversations_crmecoup 
        WHERE id = conversation_id 
        AND public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);
```

**Benefícios do RLS**:
- ✅ **Isolamento Total**: Dados de uma org não vazam para outra
- ✅ **Performance**: Filtros aplicados no nível do banco
- ✅ **Segurança**: Impossível burlar via queries maliciosas
- ✅ **Simplicidade**: Não precisa filtrar no frontend

---

## 🚀 Triggers e Automações

### Trigger de `updated_at`
```sql
CREATE OR REPLACE FUNCTION public.update_updated_at_column_crmecoup()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Aplicado em todas as tabelas com updated_at
CREATE TRIGGER update_{table}_updated_at_crmecoup
    BEFORE UPDATE ON {table}
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column_crmecoup();
```

### Setup Inicial de Organização
```sql
CREATE OR REPLACE FUNCTION handle_new_organization_crm()
RETURNS trigger AS $$
BEGIN
    -- Setup inicial: pipeline, estágios, contatos de exemplo
    PERFORM setup_initial_crm_data(NEW.id);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_organization_created_setup_crm
    AFTER INSERT ON organizations_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION handle_new_organization_crm();
```

---

## 📊 Índices de Performance

### Índices Principais
```sql
-- Memberships (queries mais frequentes)
CREATE INDEX idx_memberships_user_id_crmecoup ON memberships_crmecoup(user_id);
CREATE INDEX idx_memberships_org_id_crmecoup ON memberships_crmecoup(org_id);

-- Contatos (busca por email/telefone)
CREATE INDEX idx_contacts_email_crmecoup ON contacts_crmecoup(email);
CREATE INDEX idx_contacts_phone_crmecoup ON contacts_crmecoup(phone);

-- Conversas (ordenação por última mensagem)
CREATE INDEX idx_conversations_last_message_at_crmecoup 
ON conversations_crmecoup(last_message_at DESC);

-- Mensagens (busca por conversa)
CREATE INDEX idx_messages_conversation_id_crmecoup ON messages_crmecoup(conversation_id);

-- Deals (filtros comuns)
CREATE INDEX idx_deals_stage_id_crmecoup ON deals_crmecoup(stage_id);
CREATE INDEX idx_deals_assignee_id_crmecoup ON deals_crmecoup(assignee_id);
```

### Índices Compostos (Planejados)
```sql
-- Para queries complexas de conversas
CREATE INDEX idx_conversations_org_status_last_message 
ON conversations_crmecoup(org_id, status, last_message_at DESC);

-- Para dashboard de deals por estágio
CREATE INDEX idx_deals_org_stage_created 
ON deals_crmecoup(org_id, stage_id, created_at DESC);
```

---

## 🔄 Real-time Subscriptions

### Tabelas com Real-time Habilitado
```sql
-- Mensagens (chat em tempo real)
ALTER PUBLICATION supabase_realtime ADD TABLE messages_crmecoup;
ALTER TABLE messages_crmecoup REPLICA IDENTITY FULL;

-- Conversas (lista de conversas)
ALTER PUBLICATION supabase_realtime ADD TABLE conversations_crmecoup;
ALTER TABLE conversations_crmecoup REPLICA IDENTITY FULL;

-- Deals (pipeline CRM)
ALTER PUBLICATION supabase_realtime ADD TABLE deals_crmecoup;
ALTER TABLE deals_crmecoup REPLICA IDENTITY FULL;
```

### Como Usar no Frontend
```typescript
// Subscription para mensagens de uma conversa
const subscription = supabase
  .channel(`messages:${conversationId}`)
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'messages_crmecoup',
    filter: `conversation_id=eq.${conversationId}`
  }, (payload) => {
    console.log('Message change:', payload);
    // Atualizar estado local
  })
  .subscribe();
```

---

## 📈 Queries Otimizadas Comuns

### Dashboard de Métricas
```sql
-- Conversas ativas
SELECT COUNT(*) as active_conversations
FROM conversations_crmecoup 
WHERE org_id = $1 AND status = 'open';

-- Novos contatos hoje
SELECT COUNT(*) as new_contacts_today
FROM contacts_crmecoup 
WHERE org_id = $1 AND created_at >= CURRENT_DATE;

-- Deals por estágio
SELECT 
  s.name as stage_name,
  COUNT(d.id) as deal_count,
  COALESCE(SUM(d.value), 0) as total_value
FROM stages_crmecoup s
LEFT JOIN deals_crmecoup d ON s.id = d.stage_id
WHERE s.org_id = $1
GROUP BY s.id, s.name, s.position
ORDER BY s.position;
```

### Lista de Conversas com Contatos
```sql
SELECT 
  c.id,
  c.status,
  c.last_message_at,
  contact.name as contact_name,
  contact.phone as contact_phone,
  channel.type as channel_type,
  channel.provider,
  (
    SELECT body 
    FROM messages_crmecoup m 
    WHERE m.conversation_id = c.id 
    ORDER BY created_at DESC 
    LIMIT 1
  ) as last_message_body
FROM conversations_crmecoup c
JOIN contacts_crmecoup contact ON c.contact_id = contact.id
JOIN channels_crmecoup channel ON c.channel_id = channel.id
WHERE c.org_id = $1
ORDER BY c.last_message_at DESC
LIMIT 50;
```

---

## 🔧 Manutenção e Backup

### Limpeza de Dados Antigos
```sql
-- Remover mensagens antigas (opcional, para performance)
DELETE FROM messages_crmecoup 
WHERE created_at < NOW() - INTERVAL '1 year'
AND conversation_id IN (
  SELECT id FROM conversations_crmecoup WHERE status = 'closed'
);

-- Remover atividades antigas
DELETE FROM activities_crmecoup 
WHERE created_at < NOW() - INTERVAL '6 months';
```

### Backup de Organização
```sql
-- Backup completo de uma organização
COPY (
  SELECT 'organizations' as table_name, to_json(o) as data
  FROM organizations_crmecoup o WHERE id = $1
  UNION ALL
  SELECT 'contacts', to_json(c)
  FROM contacts_crmecoup c WHERE org_id = $1
  -- ... outras tabelas
) TO '/backup/org_$1_backup.json';
```

---

## 🔮 Roadmap do Banco

### Melhorias Planejadas

#### 1. **Particionamento de Tabelas**
```sql
-- Particionar mensagens por data para melhor performance
CREATE TABLE messages_crmecoup_2025_q1 
PARTITION OF messages_crmecoup
FOR VALUES FROM ('2025-01-01') TO ('2025-04-01');
```

#### 2. **Índices Adicionais**
```sql
-- Índice para busca full-text em mensagens
CREATE INDEX idx_messages_body_search 
ON messages_crmecoup 
USING gin(to_tsvector('portuguese', body));

-- Índice para contatos por organização + nome
CREATE INDEX idx_contacts_org_name 
ON contacts_crmecoup(org_id, name);
```

#### 3. **Views Materializadas**
```sql
-- Dashboard metrics cache
CREATE MATERIALIZED VIEW org_metrics_daily AS
SELECT 
  org_id,
  date_trunc('day', created_at) as date,
  COUNT(*) as new_contacts,
  -- ... outras métricas
FROM contacts_crmecoup
GROUP BY org_id, date_trunc('day', created_at);

-- Refresh automático
CREATE OR REPLACE FUNCTION refresh_org_metrics()
RETURNS void AS $$
BEGIN
  REFRESH MATERIALIZED VIEW org_metrics_daily;
END;
$$ LANGUAGE plpgsql;
```

#### 4. **Auditoria Completa**
```sql
-- Tabela de auditoria para todas as operações
CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT NOT NULL,
  record_id UUID NOT NULL,
  operation TEXT NOT NULL, -- INSERT, UPDATE, DELETE
  old_values JSONB,
  new_values JSONB,
  user_id UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);
```

---

## 📚 Convenções e Padrões

### Nomenclatura
- **Tabelas**: `{entity}_crmecoup` (sufixo para evitar conflitos)
- **Colunas**: `snake_case`
- **Índices**: `idx_{table}_{columns}_crmecoup`
- **Triggers**: `{action}_{table}_{purpose}_crmecoup`
- **Functions**: `{purpose}_crmecoup` ou `handle_{event}_crmecoup`

### Tipos de Dados
- **IDs**: Sempre `UUID` para segurança
- **Timestamps**: `TIMESTAMPTZ` para timezone awareness
- **JSON**: `JSONB` para performance
- **Enum Values**: `CHECK` constraints ao invés de ENUMs

### Relacionamentos
- **CASCADE**: Para dados dependentes (org → contacts)
- **SET NULL**: Para referências opcionais (deal → conversation)
- **RESTRICT**: Para prevenir exclusões acidentais (quando necessário)

---

*Documentação atualizada em: 17 de setembro de 2025*  
*Versão do Esquema: 2.0.0*  
*Baseada nas migrações atuais do sistema*
