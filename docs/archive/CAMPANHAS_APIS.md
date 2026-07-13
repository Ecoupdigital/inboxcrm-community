# 🌐 APIs e Integrações - Sistema de Campanhas

## 📋 Visão Geral

Este documento detalha todas as APIs, integrações e serviços utilizados pelo sistema de campanhas, incluindo endpoints, payloads, respostas e exemplos de uso.

---

## 🏗️ Arquitetura de APIs

### 📊 **Visão Geral da Arquitetura**

```mermaid
graph TB
    subgraph "Frontend"
        A[React Components] --> B[useCampaigns Hook]
        B --> C[Supabase Client]
    end
    
    subgraph "Backend Services"
        C --> D[Supabase Database]
        C --> E[Edge Functions]
        E --> F[campaigns-process]
        E --> G[uazapi-send]
    end
    
    subgraph "External APIs"
        G --> H[UAZ API]
        H --> I[WhatsApp Business API]
        I --> J[WhatsApp Cloud]
    end
    
    subgraph "Real-time"
        D --> K[PostgreSQL Triggers]
        K --> L[Supabase Realtime]
        L --> B
    end
```

---

## 🔌 APIs Internas

### 1. **useCampaigns Hook API**

#### **Interface Principal**
```typescript
interface UseCampaignsReturn {
  // Estado
  campaigns: Campaign[];
  loading: boolean;
  error: string | null;
  
  // Operações CRUD
  createCampaign: (data: CreateCampaignData) => Promise<Campaign>;
  updateCampaign: (id: string, data: UpdateCampaignData) => Promise<void>;
  deleteCampaign: (id: string) => Promise<void>;
  
  // Controle de execução
  startCampaign: (id: string) => Promise<void>;
  pauseCampaign: (id: string) => Promise<void>;
  resumeCampaign: (id: string) => Promise<void>;
  cancelCampaign: (id: string) => Promise<void>;
  
  // Consultas
  fetchMessages: (campaignId: string) => Promise<CampaignMessage[]>;
  fetchStats: (campaignId: string) => Promise<CampaignStats>;
  refetch: () => Promise<void>;
}
```

#### **Métodos Detalhados**

##### **createCampaign**
```typescript
const createCampaign = async (campaignData: CreateCampaignData): Promise<Campaign> => {
  // Payload
  interface CreateCampaignData {
    name: string;
    description?: string;
    channel_id: string;
    message_template: string;
    media_url?: string;
    media_type?: MediaType;
    delay_min_seconds: number;
    delay_max_seconds: number;
    scheduled_at?: string;
    filters: CampaignFilter[];
  }
  
  // Resposta
  interface Campaign {
    id: string;
    org_id: string;
    name: string;
    status: CampaignStatus;
    // ... outros campos
  }
  
  // Exemplo de uso
  const newCampaign = await createCampaign({
    name: "Campanha Black Friday",
    description: "Promoção especial de fim de ano",
    channel_id: "uuid-channel",
    message_template: "Olá {{name}}, confira nossa promoção!",
    delay_min_seconds: 5,
    delay_max_seconds: 15,
    filters: [{
      filter_type: 'deals',
      filter_config: { deal_ids: ['uuid1', 'uuid2'] }
    }]
  });
};
```

##### **startCampaign**
```typescript
const startCampaign = async (id: string): Promise<void> => {
  // Chama Edge Function campaigns-process
  const { data, error } = await supabase.functions.invoke('campaigns-process', {
    body: { 
      action: 'start_campaign', 
      campaign_id: id 
    }
  });
  
  if (error) throw error;
  
  // Atualiza estado local
  await refetch();
};
```

---

### 2. **Supabase Database API**

#### **Tabelas Principais**

##### **campaigns_crmecoup**
```sql
-- Estrutura da tabela
CREATE TABLE campaigns_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES organizations_crmecoup(id),
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'draft',
    channel_id UUID NOT NULL REFERENCES channels_crmecoup(id),
    message_template TEXT NOT NULL,
    media_url TEXT,
    media_type TEXT,
    delay_min_seconds INTEGER DEFAULT 5,
    delay_max_seconds INTEGER DEFAULT 15,
    scheduled_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    total_contacts INTEGER DEFAULT 0,
    sent_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    delivered_count INTEGER DEFAULT 0,
    read_count INTEGER DEFAULT 0,
    replied_count INTEGER DEFAULT 0,
    created_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Consultas principais
-- Buscar campanhas com filtros
SELECT 
    c.*,
    ch.type as channel_type,
    ch.provider as channel_provider,
    cs.sent_count,
    cs.delivered_count,
    cs.read_count,
    cs.replied_count,
    cs.failed_count
FROM campaigns_crmecoup c
LEFT JOIN channels_crmecoup ch ON c.channel_id = ch.id
LEFT JOIN campaign_stats_crmecoup cs ON c.id = cs.campaign_id
WHERE c.org_id = $1
  AND ($2::text IS NULL OR c.status = $2)
  AND ($3::uuid IS NULL OR c.channel_id = $3)
ORDER BY c.created_at DESC;
```

##### **campaign_messages_crmecoup**
```sql
-- Estrutura da tabela
CREATE TABLE campaign_messages_crmecoup (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES campaigns_crmecoup(id),
    contact_id UUID NOT NULL REFERENCES contacts_crmecoup(id),
    message_body TEXT NOT NULL,
    media_url TEXT,
    media_type TEXT,
    status TEXT DEFAULT 'pending',
    scheduled_at TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ,
    provider_message_id TEXT,
    error_message TEXT,
    conversation_id UUID REFERENCES conversations_crmecoup(id),
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Consultas principais
-- Buscar mensagens de uma campanha
SELECT 
    cm.*,
    c.name as contact_name,
    c.phone as contact_phone,
    c.email as contact_email
FROM campaign_messages_crmecoup cm
JOIN contacts_crmecoup c ON cm.contact_id = c.id
WHERE cm.campaign_id = $1
ORDER BY cm.scheduled_at ASC;
```

#### **Funções RPC**

##### **get_campaign_contacts**
```sql
-- Função para buscar contatos baseado nos filtros
CREATE OR REPLACE FUNCTION get_campaign_contacts(
    campaign_id_param UUID
) RETURNS TABLE(contact_id UUID, contact_data JSONB) AS $$
DECLARE
    filter_record RECORD;
    contact_record RECORD;
    filter_config JSONB;
    sql_query TEXT;
BEGIN
    FOR filter_record IN 
        SELECT * FROM campaign_filters_crmecoup 
        WHERE campaign_id = campaign_id_param
    LOOP
        filter_config := filter_record.filter_config;
        
        IF filter_record.filter_type = 'deals' THEN
            -- Buscar contatos via deals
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
            
            -- Aplicar filtros específicos
            IF filter_config ? 'deal_ids' THEN
                sql_query := sql_query || ' AND d.id = ANY(ARRAY[' || 
                    array_to_string(ARRAY(SELECT quote_literal(jsonb_array_elements_text(filter_config->'deal_ids'))), ',') || 
                    ']::uuid[])';
            END IF;
            
            -- Executar query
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

-- Exemplo de uso
SELECT * FROM get_campaign_contacts('uuid-campaign-id');
```

##### **update_campaign_stats**
```sql
-- Função para atualizar estatísticas
CREATE OR REPLACE FUNCTION update_campaign_stats(
    campaign_id_param UUID,
    stat_type TEXT,
    increment INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
    current_date DATE := CURRENT_DATE;
    current_hour INTEGER := EXTRACT(hour FROM NOW());
BEGIN
    -- Atualizar estatísticas por hora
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

-- Exemplo de uso
SELECT update_campaign_stats('uuid-campaign-id', 'sent', 1);
```

---

## 🌐 Edge Functions

### 1. **campaigns-process**

#### **Endpoint**
```
POST https://your-project.supabase.co/functions/v1/campaigns-process
```

#### **Headers**
```http
Authorization: Bearer <supabase-jwt-token>
Content-Type: application/json
```

#### **Payload**
```typescript
interface CampaignProcessRequest {
  action: 'start_campaign' | 'pause_campaign' | 'resume_campaign' | 'cancel_campaign' | 'process_message';
  campaign_id?: string;
  message_id?: string;
}
```

#### **Ações Suportadas**

##### **start_campaign**
```typescript
// Request
{
  "action": "start_campaign",
  "campaign_id": "uuid-campaign-id"
}

// Response (Success)
{
  "success": true,
  "message": "Campanha iniciada com sucesso",
  "total_contacts": 150,
  "total_messages": 150
}

// Response (Error)
{
  "error": "Erro ao iniciar campanha",
  "details": "Nenhum contato encontrado para a campanha"
}
```

##### **pause_campaign**
```typescript
// Request
{
  "action": "pause_campaign",
  "campaign_id": "uuid-campaign-id"
}

// Response
{
  "success": true,
  "message": "Campanha pausada com sucesso"
}
```

##### **process_message**
```typescript
// Request
{
  "action": "process_message",
  "message_id": "uuid-message-id"
}

// Response (Success)
{
  "success": true,
  "message": "Mensagem enviada com sucesso",
  "provider_message_id": "wamid.xxx"
}

// Response (Error)
{
  "error": "Erro ao processar mensagem",
  "details": "UAZ API timeout"
}
```

#### **Código da Edge Function**
```typescript
// campaigns-process/index.ts
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: req.headers.get('Authorization')! },
        },
      }
    );

    const { action, campaign_id, message_id } = await req.json();

    switch (action) {
      case 'start_campaign':
        return await startCampaign(supabaseClient, campaign_id);
      case 'pause_campaign':
        return await pauseCampaign(supabaseClient, campaign_id);
      case 'resume_campaign':
        return await resumeCampaign(supabaseClient, campaign_id);
      case 'cancel_campaign':
        return await cancelCampaign(supabaseClient, campaign_id);
      case 'process_message':
        return await processMessage(supabaseClient, message_id);
      default:
        return new Response(
          JSON.stringify({ error: 'Ação não reconhecida' }), 
          { 
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
          }
        );
    }
    
  } catch (error) {
    console.error('Error in campaigns-process function:', error);
    return new Response(
      JSON.stringify({ 
        error: 'Erro interno do servidor',
        details: error instanceof Error ? error.message : 'Unknown error'
      }), 
      { 
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );
  }
});
```

---

### 2. **uazapi-send**

#### **Endpoint**
```
POST https://your-project.supabase.co/functions/v1/uazapi-send
```

#### **Payload**
```typescript
interface UazApiSendRequest {
  channel_id: string;
  phone: string;
  message: string;
  media_url?: string;
  media_type?: 'image' | 'video' | 'document' | 'audio';
}

// Exemplo
{
  "channel_id": "uuid-channel",
  "phone": "5511999999999",
  "message": "Olá João, confira nossa promoção!",
  "media_url": "https://storage.supabase.co/bucket/image.jpg",
  "media_type": "image"
}
```

#### **Response**
```typescript
interface UazApiSendResponse {
  success: boolean;
  uazapi_response?: {
    id: string;
    status: string;
    timestamp: string;
  };
  error?: string;
}

// Exemplo de sucesso
{
  "success": true,
  "uazapi_response": {
    "id": "wamid.HBgLNTUxMTk5OTk5OTk5ORUCABIYFDQwQjY4QzY0QzY0QzY0QzY0QzY0",
    "status": "sent",
    "timestamp": "2025-01-20T10:30:00Z"
  }
}

// Exemplo de erro
{
  "success": false,
  "error": "Número de telefone inválido"
}
```

---

## 🔗 Integrações Externas

### 1. **UAZ API Integration**

#### **Configuração**
```typescript
// uazApiService.ts
export class UazApiService {
  private static baseUrl = import.meta.env.VITE_UAZAPI_BASE_URL;
  private static token = import.meta.env.VITE_UAZAPI_TOKEN;

  static async sendMessage(data: SendMessageData): Promise<UazApiResponse> {
    const response = await fetch(`${this.baseUrl}/send-message`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        phone: data.phone,
        message: data.message,
        media_url: data.media_url,
        media_type: data.media_type
      })
    });

    if (!response.ok) {
      throw new Error(`UAZ API error: ${response.status} ${response.statusText}`);
    }

    return await response.json();
  }

  static async uploadMedia(file: File): Promise<string> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`${this.baseUrl}/upload-media`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.token}`,
      },
      body: formData
    });

    if (!response.ok) {
      throw new Error(`Media upload error: ${response.status}`);
    }

    const result = await response.json();
    return result.media_url;
  }
}
```

#### **Endpoints UAZ API**

##### **Enviar Mensagem**
```http
POST /send-message
Authorization: Bearer <token>
Content-Type: application/json

{
  "phone": "5511999999999",
  "message": "Mensagem de texto",
  "media_url": "https://example.com/image.jpg",
  "media_type": "image"
}
```

##### **Upload de Mídia**
```http
POST /upload-media
Authorization: Bearer <token>
Content-Type: multipart/form-data

file: <binary-data>
```

##### **Status da Mensagem**
```http
GET /message-status/{message_id}
Authorization: Bearer <token>
```

---

### 2. **WhatsApp Business API**

#### **Webhook de Status**
```typescript
// uazapi-webhook/index.ts
interface WhatsAppWebhookPayload {
  object: string;
  entry: Array<{
    id: string;
    changes: Array<{
      value: {
        messaging_product: string;
        metadata: {
          display_phone_number: string;
          phone_number_id: string;
        };
        statuses: Array<{
          id: string;
          status: 'sent' | 'delivered' | 'read' | 'failed';
          timestamp: string;
          recipient_id: string;
          errors?: Array<{
            code: number;
            title: string;
            message: string;
          }>;
        }>;
      };
      field: string;
    }>;
  }>;
}

// Processar webhook
serve(async (req) => {
  const payload: WhatsAppWebhookPayload = await req.json();
  
  for (const entry of payload.entry) {
    for (const change of entry.changes) {
      if (change.field === 'messages') {
        for (const status of change.value.statuses) {
          await updateMessageStatus(status);
        }
      }
    }
  }
  
  return new Response('OK', { status: 200 });
});
```

---

## 📊 Real-time Subscriptions

### 1. **Supabase Realtime**

#### **Subscription de Campanhas**
```typescript
// useCampaigns.ts
useEffect(() => {
  if (!user) return;

  const subscription = supabase
    .channel('campaigns-updates')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'campaigns_crmecoup',
      filter: `org_id=eq.${userOrgId}`
    }, (payload) => {
      console.log('Campaign update:', payload);
      
      if (payload.eventType === 'UPDATE') {
        setCampaigns(prev => 
          prev.map(campaign => 
            campaign.id === payload.new.id 
              ? { ...campaign, ...payload.new }
              : campaign
          )
        );
      }
    })
    .subscribe();

  return () => subscription.unsubscribe();
}, [user, userOrgId]);
```

#### **Subscription de Mensagens**
```typescript
// useCampaignMessages.ts
useEffect(() => {
  if (!campaignId) return;

  const subscription = supabase
    .channel(`campaign-messages-${campaignId}`)
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'campaign_messages_crmecoup',
      filter: `campaign_id=eq.${campaignId}`
    }, (payload) => {
      setMessages(prev => 
        prev.map(message => 
          message.id === payload.new.id 
            ? { ...message, ...payload.new }
            : message
        )
      );
    })
    .subscribe();

  return () => subscription.unsubscribe();
}, [campaignId]);
```

---

## 🔒 Autenticação e Autorização

### 1. **Supabase JWT**

#### **Headers de Autenticação**
```typescript
// Configuração do cliente Supabase
const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true
    }
  }
);

// Headers automáticos
const headers = {
  'Authorization': `Bearer ${session?.access_token}`,
  'Content-Type': 'application/json'
};
```

### 2. **Row Level Security (RLS)**

#### **Políticas de Acesso**
```sql
-- Campanhas
CREATE POLICY "Users can access org campaigns" ON campaigns_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));

-- Mensagens de campanha
CREATE POLICY "Users can access org campaign messages" ON campaign_messages_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);

-- Filtros de campanha
CREATE POLICY "Users can access org campaign filters" ON campaign_filters_crmecoup
FOR ALL USING (
    campaign_id IN (
        SELECT id FROM campaigns_crmecoup 
        WHERE public.user_has_org_access_crmecoup(auth.uid(), org_id)
    )
);
```

---

## 🧪 Testes de API

### 1. **Testes Unitários**

#### **Teste do Hook useCampaigns**
```typescript
// __tests__/useCampaigns.test.ts
import { renderHook, act } from '@testing-library/react';
import { useCampaigns } from '@/hooks/useCampaigns';

describe('useCampaigns', () => {
  it('should create campaign successfully', async () => {
    const { result } = renderHook(() => useCampaigns());
    
    const campaignData = {
      name: 'Test Campaign',
      channel_id: 'test-channel-id',
      message_template: 'Hello {{name}}',
      delay_min_seconds: 5,
      delay_max_seconds: 15,
      filters: []
    };

    await act(async () => {
      await result.current.createCampaign(campaignData);
    });

    expect(result.current.campaigns).toHaveLength(1);
    expect(result.current.campaigns[0].name).toBe('Test Campaign');
  });
});
```

### 2. **Testes de Integração**

#### **Teste da Edge Function**
```typescript
// __tests__/campaigns-process.test.ts
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

Deno.test('campaigns-process start_campaign', async () => {
  const request = new Request('https://example.com', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer test-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      action: 'start_campaign',
      campaign_id: 'test-campaign-id'
    })
  });

  const response = await serve(request);
  const data = await response.json();

  assertEquals(response.status, 200);
  assertEquals(data.success, true);
});
```

---

## 📈 Monitoramento e Logs

### 1. **Estrutura de Logs**

#### **Logs de API**
```typescript
interface ApiLog {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  service: 'campaigns-process' | 'uazapi-send' | 'useCampaigns';
  operation: string;
  duration: number;
  status: 'success' | 'error';
  error?: string;
  metadata: Record<string, any>;
}

// Exemplo de log
const log: ApiLog = {
  timestamp: new Date().toISOString(),
  level: 'info',
  service: 'campaigns-process',
  operation: 'start_campaign',
  duration: 1250,
  status: 'success',
  metadata: {
    campaign_id: 'uuid-123',
    contact_count: 150,
    channel_type: 'whatsapp'
  }
};
```

### 2. **Métricas de Performance**

#### **Tempos de Resposta**
```typescript
const performanceMetrics = {
  'campaigns-process.start_campaign': {
    p50: 1200, // ms
    p95: 2500,
    p99: 5000
  },
  'uazapi-send.send_message': {
    p50: 800,
    p95: 1500,
    p99: 3000
  },
  'useCampaigns.createCampaign': {
    p50: 500,
    p95: 1000,
    p99: 2000
  }
};
```

---

## 🚀 Deploy e Configuração

### 1. **Variáveis de Ambiente**

#### **Frontend (.env)**
```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_UAZAPI_BASE_URL=https://api.uaz.com.br
VITE_UAZAPI_TOKEN=your-uaz-token
```

#### **Edge Functions (secrets)**
```bash
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
UAZAPI_BASE_URL=https://api.uaz.com.br
UAZAPI_TOKEN=your-uaz-token
```

### 2. **Deploy das Edge Functions**

#### **Deploy via CLI**
```bash
# Instalar Supabase CLI
npm install -g supabase

# Login
supabase login

# Deploy das functions
supabase functions deploy campaigns-process
supabase functions deploy uazapi-send
supabase functions deploy uazapi-webhook
```

---

## 🔧 Troubleshooting

### 1. **Problemas Comuns**

#### **Erro de Autenticação**
```typescript
// Verificar token JWT
const { data: { session } } = await supabase.auth.getSession();
if (!session) {
  throw new Error('Usuário não autenticado');
}

// Verificar permissões
const { data: membership } = await supabase
  .from('memberships_crmecoup')
  .select('org_id, role')
  .eq('user_id', session.user.id)
  .single();

if (!membership) {
  throw new Error('Usuário não tem acesso à organização');
}
```

#### **Erro de Rate Limit**
```typescript
// Implementar retry com backoff
const retryWithBackoff = async (fn: () => Promise<any>, maxRetries = 3) => {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (error.status === 429 && i < maxRetries - 1) {
        const delay = Math.pow(2, i) * 1000; // Exponential backoff
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }
};
```

### 2. **Debug de APIs**

#### **Logs Detalhados**
```typescript
// Habilitar logs de debug
const DEBUG = import.meta.env.DEV;

const debugLog = (message: string, data?: any) => {
  if (DEBUG) {
    console.log(`[API DEBUG] ${message}`, data);
  }
};

// Uso
debugLog('Starting campaign', { campaignId, userId });
```

---

*Documentação de APIs atualizada em: Janeiro 2025*
*Versão das APIs: 1.0.0*
