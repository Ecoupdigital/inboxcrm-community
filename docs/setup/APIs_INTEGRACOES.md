# 🔌 APIs e Integrações - InboxCRM Deal Flow

## 📋 Visão Geral

O sistema InboxCRM integra-se com múltiplas APIs e serviços externos para fornecer funcionalidades completas de comunicação e gerenciamento. Este documento detalha todas as integrações, APIs e webhooks implementados.

---

## 🏗️ Arquitetura de Integrações

```mermaid
graph TB
    subgraph "Frontend"
        REACT[React App]
        HOOKS[Custom Hooks]
    end
    
    subgraph "Backend (Supabase)"
        CLIENT[Supabase Client]
        AUTH[Supabase Auth]
        DB[PostgreSQL]
        STORAGE[Supabase Storage]
        EDGES[Edge Functions]
    end
    
    subgraph "External APIs"
        UAZAPI[UazAPI WhatsApp]
        WEBHOOKS[Webhook Endpoints]
    end
    
    REACT --> HOOKS
    HOOKS --> CLIENT
    CLIENT --> AUTH
    CLIENT --> DB
    CLIENT --> STORAGE
    CLIENT --> EDGES
    EDGES --> UAZAPI
    UAZAPI --> WEBHOOKS
    WEBHOOKS --> EDGES
```

---

## 🔐 Supabase - Backend Principal

### Configuração do Cliente
```typescript
// src/integrations/supabase/client.ts
export const supabase = createClient<Database>(
  "https://YOUR_PROJECT_REF.supabase.co",
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...", // Chave pública
  {
    auth: {
      storage: localStorage,
      persistSession: true,
      autoRefreshToken: true,
    }
  }
);
```

### Funcionalidades Utilizadas

#### 1. **Autenticação (Supabase Auth)**
```typescript
// Login
const { data, error } = await supabase.auth.signInWithPassword({
  email: 'user@example.com',
  password: 'password123'
});

// Logout
await supabase.auth.signOut();

// Verificar sessão
const { data: { session } } = await supabase.auth.getSession();
```

#### 2. **Database (PostgreSQL)**
```typescript
// CRUD Operations
const { data, error } = await supabase
  .from('contacts_crmecoup')
  .select('*')
  .eq('org_id', orgId);

const { data, error } = await supabase
  .from('messages_crmecoup')
  .insert({ conversation_id, body, direction: 'out' });
```

#### 3. **Real-time Subscriptions**
```typescript
// Subscription para mensagens
const subscription = supabase
  .channel(`messages:${conversationId}`)
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'messages_crmecoup',
    filter: `conversation_id=eq.${conversationId}`
  }, handleMessageChange)
  .subscribe();
```

#### 4. **Storage (Arquivos de Mídia)**
```typescript
// Upload de arquivo
const { data, error } = await supabase.storage
  .from('media-files')
  .upload(filePath, file, {
    contentType: 'image/jpeg',
    upsert: false
  });

// URL pública
const { data } = supabase.storage
  .from('media-files')
  .getPublicUrl(filePath);
```

#### 5. **Row Level Security (RLS)**
```sql
-- Política de segurança aplicada em todas as tabelas
CREATE POLICY "Users can access org data" ON contacts_crmecoup
FOR ALL USING (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);
```

---

## 📱 UazAPI - Integração WhatsApp

### Visão Geral
A UazAPI é o provedor principal para integração com WhatsApp, permitindo envio e recebimento de mensagens, mídia e gerenciamento de status.

### Configuração do Canal
```json
{
  "type": "whatsapp",
  "provider": "UazAPI",
  "config_json": {
    "token": "sua_api_key_aqui",
    "base_url": "https://api.uazapi.com",
    "instance_name": "nome_da_instancia"
  },
  "is_active": true
}
```

### Edge Function: `uazapi-send`

#### Endpoint
```
POST /functions/v1/uazapi-send
```

#### Payload
```json
{
  "channel_id": "uuid",
  "phone": "(11) 99999-9999",
  "message": "Texto da mensagem",
  "media_url": "https://exemplo.com/imagem.jpg", // Opcional
  "media_type": "image" // Opcional
}
```

#### Processamento de Telefone
```typescript
// Limpeza e formatação E.164
const cleanPhone = phone.replace(/\D/g, ''); // Remove não-dígitos
let e164 = cleanPhone;

// Adiciona código do país (55) se necessário
if (!/^\d{12,15}$/.test(e164) || !e164.startsWith('55')) {
  if (/^\d{10,11}$/.test(e164)) {
    e164 = `55${e164}`;
  }
}

// Formato final: "5511999999999"
const chatId = `${e164}@c.us`;
```

#### Endpoints UazAPI Testados
1. **Endpoint Principal**: `/send/text`
```json
POST https://api.uazapi.com/instance-name/send/text
Headers: { "token": "API_KEY", "Content-Type": "application/json" }
Body: {
  "number": "5511999999999",
  "text": "Mensagem de texto"
}
```

2. **Endpoint de Mídia**: `/send/media`
```json
POST https://api.uazapi.com/instance-name/send/media
Headers: { "token": "API_KEY", "Content-Type": "application/json" }
Body: {
  "number": "5511999999999",
  "type": "image",
  "file": "https://url-da-imagem.jpg",
  "text": "Legenda opcional"
}
```

#### Tratamento de Erros
```typescript
// Códigos de status comuns
const statusMessages = {
  401: 'Token inválido - verificar credenciais',
  403: 'Sem permissão - instância pode estar inativa',
  404: 'Endpoint não encontrado - verificar base_url',
  422: 'Dados inválidos - verificar formato do telefone',
  500: 'Erro interno do servidor UazAPI'
};
```

### Edge Function: `uazapi-webhook`

#### Endpoint
```
POST /functions/v1/uazapi-webhook
```

#### Eventos Suportados
1. **`messages`** - Nova mensagem recebida
2. **`messages_update`** - Atualização de status de mensagem
3. **`connection`** - Mudança de status de conexão

#### Processamento de Mensagem Recebida
```typescript
async function handleIncomingMessage(supabaseClient, webhookData) {
  // 1. Extrair dados da mensagem
  const messageText = webhookData.message?.text || webhookData.body || '';
  const senderPhone = extractPhoneNumber(webhookData.from || webhookData.chatId);
  const messageId = webhookData.message?.id || webhookData.messageId;
  
  // 2. Processar mídia (se houver)
  if (webhookData.message?.mediaType) {
    const mediaUrl = await downloadMediaViaUazAPI(
      supabaseClient,
      messageId,
      webhookData.message.mediaType,
      webhookData.message.content?.mimetype
    );
  }
  
  // 3. Encontrar ou criar contato
  const contact = await findOrCreateContact(
    supabaseClient, 
    senderPhone, 
    webhookData.senderName, 
    channel.org_id
  );
  
  // 4. Encontrar ou criar conversa
  const conversation = await findOrCreateConversation(
    supabaseClient, 
    contact, 
    channel
  );
  
  // 5. Salvar mensagem
  await supabaseClient
    .from('messages_crmecoup')
    .insert({
      conversation_id: conversation.id,
      direction: 'in',
      body: messageText,
      media_url: mediaUrl,
      status: 'delivered',
      provider_message_id: messageId
    });
}
```

#### Download de Mídia
```typescript
// Endpoint oficial UazAPI para download
POST /message/download
Body: {
  "id": "message_id",
  "return_base64": false,
  "generate_mp3": false,
  "return_link": false,
  "transcribe": false
}

// Formatos de resposta suportados:
// 1. Base64: result.data, result.base64
// 2. URL direta: result.url, result.mediaUrl
// 3. Buffer: result.buffer
// 4. Nested content: result.content.*
```

---

## 🎣 Hooks de Integração

### useChannels()
Gerencia canais de comunicação e suas configurações.

```typescript
export function useChannels() {
  // CRUD operations
  const fetchChannels = async () => { /* ... */ };
  const createChannel = async (channelData) => { /* ... */ };
  const updateChannel = async (id, updates) => { /* ... */ };
  const deleteChannel = async (id) => { /* ... */ };
  const toggleChannelStatus = async (id) => { /* ... */ };
  
  return {
    channels,
    loading,
    error,
    fetchChannels,
    createChannel,
    updateChannel,
    deleteChannel,
    toggleChannelStatus
  };
}
```

### useMessages()
Gerencia mensagens com real-time e integração com UazAPI.

```typescript
export function useMessages(conversationId?: string) {
  // Real-time subscription
  useEffect(() => {
    if (!conversationId) return;
    
    const subscription = supabase
      .channel(`messages:${conversationId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'messages_crmecoup',
        filter: `conversation_id=eq.${conversationId}`
      }, handleMessageChange)
      .subscribe();
      
    return () => subscription.unsubscribe();
  }, [conversationId]);
  
  // Send message via UazAPI
  const sendMessage = async (body: string, mediaFile?: File) => {
    try {
      // 1. Save to database
      const { data: message } = await supabase
        .from('messages_crmecoup')
        .insert({
          conversation_id: conversationId,
          direction: 'out',
          body,
          status: 'queued'
        })
        .select()
        .single();
      
      // 2. Send via UazAPI Edge Function
      const response = await supabase.functions.invoke('uazapi-send', {
        body: {
          channel_id: conversation.channel_id,
          phone: conversation.contact.phone,
          message: body,
          media_url: mediaFile ? await uploadMedia(mediaFile) : null
        }
      });
      
      // 3. Update status based on response
      await supabase
        .from('messages_crmecoup')
        .update({
          status: response.error ? 'failed' : 'sent',
          error_json: response.error || null
        })
        .eq('id', message.id);
        
    } catch (error) {
      console.error('Error sending message:', error);
      toast({
        title: "Erro ao enviar mensagem",
        description: error.message,
        variant: "destructive"
      });
    }
  };
  
  return {
    messages,
    loading,
    error,
    sendMessage,
    markAsRead
  };
}
```

---

## 🗄️ Storage de Mídia

### Configuração do Bucket
```sql
-- Bucket para arquivos de mídia
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'media-files',
  'media-files',
  true,
  10485760, -- 10MB
  ARRAY[
    'image/jpeg', 'image/png', 'image/gif', 'image/webp',
    'video/mp4', 'video/quicktime',
    'audio/mpeg', 'audio/wav', 'audio/ogg',
    'application/pdf', 'text/plain'
  ]
);
```

### Estrutura de Diretórios
```
media-files/
├── media/
│   └── whatsapp/
│       ├── full/           # Arquivos originais
│       └── thumbnails/     # Miniaturas
├── uploads/
│   └── org-{uuid}/         # Por organização
│       ├── images/
│       ├── documents/
│       └── audio/
```

### Políticas de Segurança
```sql
-- Upload apenas para usuários da organização
CREATE POLICY "Users can upload to their org" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'media-files' AND
  EXISTS (
    SELECT 1 FROM public.memberships_crmecoup m
    WHERE m.user_id = auth.uid()
    AND (storage.foldername(name))[2] = m.org_id::text
  )
);

-- Visualização pública (necessário para WhatsApp)
CREATE POLICY "Public can view media files" ON storage.objects
FOR SELECT TO public
USING (bucket_id = 'media-files');
```

---

## 🔄 Fluxos de Integração

### 1. Envio de Mensagem
```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Supabase
    participant EdgeFunction
    participant UazAPI
    participant Webhook
    
    User->>Frontend: Digita mensagem + envia
    Frontend->>Supabase: Insert message (status: queued)
    Frontend->>EdgeFunction: POST /uazapi-send
    EdgeFunction->>UazAPI: POST /send/text
    UazAPI-->>EdgeFunction: Response (success/error)
    EdgeFunction-->>Frontend: Response
    Frontend->>Supabase: Update message status
    
    Note over UazAPI: Processamento assíncrono
    UazAPI->>Webhook: POST /uazapi-webhook (status update)
    Webhook->>Supabase: Update message status
    Supabase-->>Frontend: Real-time update
```

### 2. Recebimento de Mensagem
```mermaid
sequenceDiagram
    participant WhatsApp
    participant UazAPI
    participant Webhook
    participant Supabase
    participant Frontend
    
    WhatsApp->>UazAPI: Nova mensagem recebida
    UazAPI->>Webhook: POST /uazapi-webhook (event: messages)
    Webhook->>Webhook: Process message data
    Webhook->>Supabase: Find/create contact
    Webhook->>Supabase: Find/create conversation
    Webhook->>Supabase: Insert message (direction: in)
    Supabase-->>Frontend: Real-time notification
    Frontend-->>Frontend: Update chat UI
```

### 3. Download de Mídia
```mermaid
sequenceDiagram
    participant Webhook
    participant UazAPI
    participant Storage
    
    Webhook->>Webhook: Detect media message
    Webhook->>UazAPI: POST /message/download
    UazAPI-->>Webhook: Media data (base64/URL/buffer)
    Webhook->>Storage: Upload to Supabase Storage
    Storage-->>Webhook: Public URL
    Webhook->>Webhook: Save message with media_url
```

---

## ⚙️ Configurações e Variáveis

### Variáveis de Ambiente (Edge Functions)
```bash
# Supabase
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...

# UazAPI (configurado por canal)
# Cada canal tem sua própria configuração no config_json
```

### Configuração de Canal UazAPI
```typescript
interface UazApiConfig {
  token: string;           // API Key da instância
  base_url: string;        // URL base (ex: https://api.uazapi.com)
  instance_name: string;   // Nome da instância
  webhook_url?: string;    // URL do webhook (opcional)
}
```

---

## 🔧 Debugging e Monitoramento

### Logs Estruturados
```typescript
// Edge Functions logging
console.log('UazAPI Attempt:', { 
  type: isMediaMessage ? 'MEDIA' : 'TEXT',
  url: `${base_url}${endpoint}`,
  headers: { ...headers, token: '[REDACTED]' },
  body: requestBody
});

console.log('UazAPI Response:', { 
  status: response.status,
  statusText: response.statusText,
  data: responseData
});
```

### Monitoramento de Status
```sql
-- Query para verificar mensagens falhadas
SELECT 
  m.id,
  m.body,
  m.status,
  m.error_json,
  c.name as contact_name,
  ch.provider
FROM messages_crmecoup m
JOIN conversations_crmecoup conv ON m.conversation_id = conv.id
JOIN contacts_crmecoup c ON conv.contact_id = c.id
JOIN channels_crmecoup ch ON conv.channel_id = ch.id
WHERE m.status = 'failed'
ORDER BY m.created_at DESC;
```

### Verificação de Saúde das Integrações
```typescript
// Teste de conectividade UazAPI
const healthCheck = async (channelConfig) => {
  try {
    const response = await fetch(`${channelConfig.base_url}/status`, {
      headers: { 'token': channelConfig.token }
    });
    return response.ok;
  } catch (error) {
    return false;
  }
};
```

---

## 🚨 Tratamento de Erros

### Códigos de Erro Comuns

| Código | Descrição | Ação Recomendada |
|--------|-----------|------------------|
| 401 | Token inválido | Verificar credenciais do canal |
| 403 | Sem permissão | Verificar se instância está ativa |
| 404 | Endpoint não encontrado | Verificar base_url |
| 422 | Dados inválidos | Verificar formato do telefone |
| 500 | Erro interno | Tentar novamente mais tarde |

### Retry Logic
```typescript
const sendWithRetry = async (payload, maxRetries = 3) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await sendMessage(payload);
      if (response.ok) return response;
    } catch (error) {
      if (attempt === maxRetries) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
};
```

### Fallback Strategies
```typescript
// Fallback para download de mídia
const downloadMediaWithFallback = async (messageId, mediaType) => {
  try {
    // Tentativa 1: Download via API oficial
    return await downloadMediaViaUazAPI(messageId);
  } catch (error) {
    try {
      // Tentativa 2: Usar thumbnail se disponível
      return await uploadThumbnailToStorage(thumbnail);
    } catch (fallbackError) {
      // Tentativa 3: Placeholder baseado no tipo
      return getMediaPlaceholder(mediaType);
    }
  }
};
```

---

## 📈 Métricas e Performance

### Métricas de Integração
- **Taxa de Sucesso**: Mensagens enviadas com sucesso / Total de tentativas
- **Tempo de Resposta**: Latência média das APIs externas
- **Uptime**: Disponibilidade dos serviços integrados
- **Throughput**: Mensagens processadas por minuto

### Otimizações Implementadas
1. **Connection Pooling**: Reutilização de conexões HTTP
2. **Retry Logic**: Tentativas automáticas em caso de falha
3. **Circuit Breaker**: Proteção contra cascata de falhas
4. **Rate Limiting**: Controle de taxa de requisições
5. **Caching**: Cache de configurações de canal

---

## 🔮 Roadmap de Integrações

### Próximas Integrações Planejadas
1. **Instagram Direct**: Mensagens do Instagram
2. **Email (SMTP/IMAP)**: Integração com provedores de email
3. **Telegram Bot API**: Suporte ao Telegram
4. **Facebook Messenger**: Mensagens do Facebook
5. **SMS (Twilio)**: Envio de SMS
6. **WebChat Widget**: Chat incorporado em websites

### Melhorias Técnicas
1. **GraphQL**: Substituição gradual do REST
2. **Webhook Signatures**: Verificação de autenticidade
3. **Rate Limiting Avançado**: Por usuário e organização
4. **Monitoring**: Dashboards de saúde das integrações
5. **A/B Testing**: Testes de diferentes provedores

---

*Documentação atualizada em: 17 de setembro de 2025*  
*Versão das APIs: 2.0.0*  
*Baseada na implementação atual do sistema*
