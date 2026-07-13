# 🏗️ Arquitetura do Sistema - InboxCRM Deal Flow

## 📋 Visão Geral

O **InboxCRM Deal Flow** é uma aplicação CRM completa que integra gestão de conversas, contatos, deals e canais de comunicação em uma única plataforma. O sistema foi projetado com arquitetura modular, escalável e baseada em componentes reutilizáveis.

### Características Principais
- ✅ **Arquitetura Multi-tenant**: Isolamento completo por organização
- ✅ **Sistema de Permissões**: Controle granular de acesso baseado em roles
- ✅ **Real-time**: Atualizações em tempo real via WebSockets
- ✅ **Modular**: Organização por domínios de negócio
- ✅ **Type-Safe**: TypeScript em todo o codebase
- ✅ **Responsive**: Interface adaptável a diferentes dispositivos
- ✅ **Escalável**: Preparado para crescimento horizontal

---

## 🔐 Sistema de Permissões

### Arquitetura de Segurança
O sistema implementa um modelo de permissões baseado em **RBAC (Role-Based Access Control)** com suporte a permissões personalizadas por usuário.

```mermaid
graph TD
    subgraph "Usuários"
        U1[Usuário 1]
        U2[Usuário 2]
        U3[Usuário 3]
    end
    
    subgraph "Roles"
        R1[Owner]
        R2[Administrator]
        R3[Agent]
        R4[Viewer]
        R5[Custom Role]
    end
    
    subgraph "Permissões"
        P1[conversations.view]
        P2[conversations.assign]
        P3[deals.create]
        P4[settings.users]
        P5[settings.pipelines]
        P6[...]
    end
    
    U1 --> R1
    U2 --> R2
    U3 --> R3
    
    R1 --> P1
    R1 --> P2
    R1 --> P3
    R1 --> P4
    R1 --> P5
    
    R2 --> P1
    R2 --> P2
    R2 --> P3
    R2 --> P4
    
    R3 --> P1
    
    U3 -.-> P3
    U3 -.-> P4
```

### Níveis de Permissão
- **Owner**: Acesso completo ao sistema e organizações
- **Administrator**: Gerenciamento de usuários, pipelines e configurações
- **Agent**: Acesso a conversas e deals, sem gerenciamento
- **Viewer**: Acesso somente leitura
- **Custom Roles**: Roles personalizados com permissões específicas

### Controle de Acesso
- ✅ **Frontend**: Componentes `PermissionGuard` e hook `usePermissions`
- ✅ **Backend**: Row Level Security (RLS) no PostgreSQL
- ✅ **API**: Validação de permissões em Edge Functions

---

## 🎯 Stack Tecnológica

### Frontend Core
```typescript
React 18.3.1          // Framework principal
TypeScript 5.8.3      // Tipagem estática
Vite 5.4.19           // Build tool e dev server
React Router DOM 6.30.1  // Roteamento SPA
```

### UI & Styling
```typescript
Tailwind CSS 3.4.17   // Framework CSS utilitário
shadcn/ui             // Sistema de componentes
Radix UI              // Componentes primitivos acessíveis
Lucide React          // Biblioteca de ícones
```

### Estado & Dados
```typescript
@tanstack/react-query 5.83.0  // Gerenciamento de estado servidor
React Hook Form 7.61.1        // Formulários
Zod 3.25.76                   // Validação de esquemas
React Context API             // Estado global da aplicação
```

### Backend & Database
```typescript
Supabase              // Backend-as-a-Service
PostgreSQL            // Banco de dados relacional
Row Level Security    // Segurança a nível de linha
Supabase Auth         // Autenticação
Edge Functions        // Serverless functions
```

### Integrações & Funcionalidades Especiais
```typescript
@dnd-kit              // Drag and drop (pipeline CRM)
EmojiPicker React     // Seletor de emojis
LameJS                // Conversão de áudio
date-fns              // Manipulação de datas
Recharts              // Gráficos e métricas
```

---

## 🏛️ Arquitetura de Alto Nível

```mermaid
graph TB
    subgraph "Frontend Layer"
        UI[React Components]
        HOOKS[Custom Hooks]
        CONTEXT[Context Providers]
    end
    
    subgraph "API Layer"
        SUPABASE[Supabase Client]
        EDGES[Edge Functions]
        REALTIME[Real-time Subscriptions]
    end
    
    subgraph "Database Layer"
        POSTGRES[PostgreSQL]
        RLS[Row Level Security]
        STORAGE[Supabase Storage]
    end
    
    subgraph "External APIs"
        UAZAPI[UazAPI WhatsApp]
        WEBHOOKS[Webhook Handlers]
    end
    
    UI --> HOOKS
    HOOKS --> SUPABASE
    SUPABASE --> POSTGRES
    SUPABASE --> STORAGE
    EDGES --> UAZAPI
    UAZAPI --> WEBHOOKS
    REALTIME --> UI
```

---

## 📁 Estrutura de Diretórios Detalhada

```
src/
├── components/              # Componentes React organizados por domínio
│   ├── channels/           # 🔌 Gestão de canais de comunicação
│   │   ├── ChannelCard.tsx        # Card de canal com status
│   │   ├── ChannelForm.tsx        # Formulário de configuração
│   │   ├── UazApiConfigGuide.tsx  # Guia específico UazAPI
│   │   └── UazApiErrorDialog.tsx  # Diálogo de erros detalhados
│   │
│   ├── contacts/           # 👥 Gestão de contatos
│   │   ├── ContactCard.tsx        # Visualização de contato
│   │   ├── ContactForm.tsx        # Formulário CRUD
│   │   └── CreateConversationDialog.tsx  # Iniciar conversa
│   │
│   ├── crm/               # 💼 Pipeline de vendas
│   │   ├── DealCard.tsx           # Card de deal (draggable)
│   │   ├── DealForm.tsx           # Formulário de deals
│   │   └── DroppableStage.tsx     # Coluna do pipeline
│   │
│   ├── inbox/             # 💬 Sistema de mensagens
│   │   ├── ChatArea.tsx           # Interface de chat completa
│   │   ├── ConversationList.tsx   # Lista de conversas
│   │   ├── MicrophonePermissionDialog.tsx  # Permissões de áudio
│   │   └── BrowserSupportDialog.tsx       # Verificação de suporte
│   │
│   ├── landing/           # 🏠 Página inicial
│   │   ├── Hero.tsx               # Seção principal
│   │   ├── Features.tsx           # Lista de funcionalidades
│   │   ├── Navbar.tsx             # Navegação pública
│   │   └── Footer.tsx             # Rodapé
│   │
│   ├── layout/            # 🎨 Layout da aplicação
│   │   ├── AppLayout.tsx          # Layout principal autenticado
│   │   └── AppSidebar.tsx         # Sidebar com navegação
│   │
│   └── ui/                # 🧩 Componentes base (shadcn/ui)
│       ├── button.tsx, input.tsx, dialog.tsx...
│       └── [40+ componentes UI reutilizáveis]
│
├── contexts/              # 🌐 Contextos React
│   └── AuthContext.tsx            # Gerenciamento de autenticação
│
├── hooks/                 # 🎣 Hooks customizados por domínio
│   ├── useAuth.ts                 # Autenticação (via Context)
│   ├── useChannels.ts             # CRUD de canais
│   ├── useContacts.ts             # CRUD de contatos
│   ├── useConversations.ts        # Gestão de conversas + real-time
│   ├── useMessages.ts             # Sistema de mensagens + real-time
│   ├── useDeals.ts                # CRUD de deals
│   ├── usePipelines.ts            # Gestão de pipelines
│   ├── useStages.ts               # Gestão de estágios
│   ├── useAudioRecorder.ts        # Gravação de áudio
│   ├── use-mobile.tsx             # Detecção de dispositivo móvel
│   └── use-toast.ts               # Sistema de notificações
│
├── integrations/          # 🔗 Integrações externas
│   └── supabase/
│       ├── client.ts              # Cliente Supabase configurado
│       └── types.ts               # Tipos gerados automaticamente
│
├── lib/                   # 🛠️ Utilitários
│   └── utils.ts                   # Funções auxiliares (cn, etc.)
│
├── pages/                 # 📄 Páginas da aplicação
│   ├── app/               # Páginas autenticadas
│   │   ├── Dashboard.tsx          # Dashboard com métricas
│   │   ├── Inbox.tsx              # Sistema de mensagens
│   │   ├── Contacts.tsx           # Gestão de contatos
│   │   ├── CRM.tsx                # Pipeline de vendas
│   │   └── Channels.tsx           # Configuração de canais
│   │
│   ├── Home.tsx                   # Página inicial pública
│   ├── Login.tsx                  # Página de login
│   ├── Signup.tsx                 # Página de registro
│   ├── Index.tsx                  # Roteamento principal
│   └── NotFound.tsx               # Página 404
│
└── assets/                # 🎨 Recursos estáticos
    └── hero-crm.jpg               # Imagem do hero
```

---

## 🔄 Padrões Arquiteturais

### 1. **Organização por Domínio**
Cada funcionalidade principal (inbox, crm, contacts, channels) possui:
- **Componentes específicos**: UI dedicada ao domínio
- **Hook customizado**: Lógica de estado e API encapsulada
- **Tipos TypeScript**: Interfaces bem definidas

### 2. **Hook Pattern**
```typescript
// Exemplo: useContacts()
export function useContacts() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // CRUD operations
  const fetchContacts = async () => { /* ... */ };
  const createContact = async (data) => { /* ... */ };
  const updateContact = async (id, updates) => { /* ... */ };
  const deleteContact = async (id) => { /* ... */ };
  
  return {
    contacts,
    loading,
    error,
    fetchContacts,
    createContact,
    updateContact,
    deleteContact
  };
}
```

### 3. **Component Composition**
```typescript
// Componentes pequenos e focados
function ContactCard({ contact, onEdit, onDelete }) {
  return (
    <Card>
      <CardHeader>
        <ContactAvatar contact={contact} />
        <ContactInfo contact={contact} />
      </CardHeader>
      <CardActions onEdit={onEdit} onDelete={onDelete} />
    </Card>
  );
}
```

### 4. **Type Safety Completo**
```typescript
// Interfaces derivadas do banco de dados
export interface Contact {
  id: string;
  org_id: string;
  name: string;
  email?: string;
  phone?: string;
  external_id?: string;
  attributes_json?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

// Tipos para formulários
type ContactFormData = Omit<Contact, 'id' | 'created_at' | 'updated_at'>;
```

---

## 🗄️ Arquitetura de Dados

### Modelo Entidade-Relacionamento

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ MEMBERSHIPS : has
    ORGANIZATIONS ||--o{ CHANNELS : owns
    ORGANIZATIONS ||--o{ CONTACTS : manages
    ORGANIZATIONS ||--o{ CONVERSATIONS : handles
    ORGANIZATIONS ||--o{ PIPELINES : uses
    ORGANIZATIONS ||--o{ DEALS : tracks
    
    MEMBERSHIPS }o--|| USERS : belongs_to
    
    CHANNELS ||--o{ CONVERSATIONS : receives
    CONTACTS ||--o{ CONVERSATIONS : participates
    CONVERSATIONS ||--o{ MESSAGES : contains
    CONVERSATIONS ||--o| DEALS : may_generate
    
    PIPELINES ||--o{ STAGES : contains
    STAGES ||--o{ DEALS : holds
    CONTACTS ||--o{ DEALS : related_to
    
    ORGANIZATIONS {
        uuid id PK
        text name
        timestamp created_at
        timestamp updated_at
    }
    
    MEMBERSHIPS {
        uuid id PK
        uuid org_id FK
        uuid user_id FK
        text role
        timestamp created_at
    }
    
    CONTACTS {
        uuid id PK
        uuid org_id FK
        text name
        text email
        text phone
        text external_id
        jsonb attributes_json
        timestamp created_at
        timestamp updated_at
    }
    
    CONVERSATIONS {
        uuid id PK
        uuid org_id FK
        uuid channel_id FK
        uuid contact_id FK
        text status
        uuid assignee_id
        timestamp last_message_at
        timestamp created_at
        timestamp updated_at
    }
    
    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        text direction
        text body
        text media_url
        text status
        jsonb error_json
        timestamp created_at
    }
    
    DEALS {
        uuid id PK
        uuid org_id FK
        uuid pipeline_id FK
        uuid stage_id FK
        uuid contact_id FK
        uuid conversation_id FK
        text title
        numeric value
        text intent
        uuid assignee_id
        timestamp created_at
        timestamp updated_at
    }
```

### Principais Relacionamentos

1. **Multi-tenancy**: Tudo é isolado por `org_id`
2. **Conversas**: Centro da comunicação, conectam canais e contatos
3. **Deals**: Podem ser criados a partir de conversas
4. **Real-time**: Mensagens e conversas atualizam em tempo real
5. **Segurança**: RLS garante acesso apenas aos dados da organização

---

## 🔐 Arquitetura de Segurança

### Row Level Security (RLS)
```sql
-- Função de verificação de acesso
CREATE FUNCTION user_has_org_access_crmecoup(user_id UUID, org_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM memberships_crmecoup 
    WHERE user_id = $1 AND org_id = $2
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Política aplicada em todas as tabelas
CREATE POLICY "Users can access org data" ON contacts_crmecoup
FOR ALL USING (
  public.user_has_org_access_crmecoup(auth.uid(), org_id)
);
```

### Camadas de Segurança
1. **Frontend**: Validação com Zod + React Hook Form
2. **Transporte**: HTTPS obrigatório
3. **Autenticação**: Supabase Auth com JWT
4. **Autorização**: RLS baseado em organizações
5. **API**: Edge Functions para operações sensíveis

---

## 🔄 Fluxos de Dados Principais

### 1. Fluxo de Autenticação
```mermaid
sequenceDiagram
    participant User
    participant AuthContext
    participant Supabase
    participant Database
    
    User->>AuthContext: login(email, password)
    AuthContext->>Supabase: signInWithPassword()
    Supabase->>Database: Validate credentials
    Database-->>Supabase: User data + JWT
    Supabase-->>AuthContext: Session established
    AuthContext-->>User: Redirect to /app
```

### 2. Fluxo de Mensagens Real-time
```mermaid
sequenceDiagram
    participant UserA
    participant ChatArea
    participant useMessages
    participant Supabase
    participant UserB
    
    UserA->>ChatArea: Type message + send
    ChatArea->>useMessages: sendMessage(body)
    useMessages->>Supabase: Insert message
    Supabase-->>useMessages: Real-time notification
    useMessages-->>ChatArea: Update messages state
    ChatArea-->>UserA: Show message sent
    
    Supabase-->>UserB: Real-time subscription
    UserB-->>UserB: Auto-update chat
```

### 3. Fluxo de Pipeline CRM
```mermaid
sequenceDiagram
    participant User
    participant CRMPage
    participant useDeals
    participant DragDrop
    participant Supabase
    
    User->>DragDrop: Drag deal to new stage
    DragDrop->>CRMPage: onDragEnd(dealId, newStageId)
    CRMPage->>useDeals: updateDeal(dealId, {stage_id: newStageId})
    useDeals->>Supabase: Update deal in database
    Supabase-->>useDeals: Success response
    useDeals-->>CRMPage: Refresh deals data
    CRMPage-->>User: Visual feedback + updated pipeline
```

---

## 🎣 Sistema de Hooks

### Hooks de Domínio
| Hook | Responsabilidade | Features |
|------|------------------|----------|
| `useAuth()` | Autenticação | Login, logout, estado do usuário |
| `useChannels()` | Canais | CRUD, toggle ativo/inativo |
| `useContacts()` | Contatos | CRUD completo |
| `useConversations()` | Conversas | CRUD + real-time + atribuição |
| `useMessages()` | Mensagens | CRUD + real-time + status |
| `useDeals()` | Deals | CRUD + movimentação entre estágios |
| `usePipelines()` | Pipelines | CRUD + pipeline padrão |
| `useStages()` | Estágios | CRUD + ordenação |

### Hooks Utilitários
| Hook | Responsabilidade |
|------|------------------|
| `useToast()` | Notificações |
| `useMobile()` | Detecção de dispositivo |
| `useAudioRecorder()` | Gravação de áudio |

---

## 🌐 Integrações Externas

### UazAPI (WhatsApp)
```typescript
// Edge Function: uazapi-send
const sendMessage = async (phone: string, message: string) => {
  // Múltiplas tentativas com diferentes endpoints
  const endpoints = [
    { url: `/sendText`, method: 'POST' },
    { url: `/sendMessage`, method: 'POST' },
    { url: `/send/text`, method: 'POST' }
  ];
  
  // Processamento de telefone para formato E.164
  const e164Phone = formatToE164(phone);
  
  // Tentativa de envio com fallback
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint.url, {
        method: endpoint.method,
        headers: { 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ chatId: `${e164Phone}@c.us`, text: message })
      });
      
      if (response.ok) return response;
    } catch (error) {
      console.error(`Endpoint ${endpoint.url} failed:`, error);
    }
  }
  
  throw new Error('All endpoints failed');
};
```

### Webhook Handler
```typescript
// Edge Function: uazapi-webhook
export default async function handler(req: Request) {
  const webhook = await req.json();
  
  switch (webhook.event) {
    case 'message.received':
      await handleIncomingMessage(webhook.data);
      break;
    case 'message.status':
      await updateMessageStatus(webhook.data);
      break;
    case 'connection.status':
      await updateChannelStatus(webhook.data);
      break;
  }
}
```

---

## 📊 Sistema de Real-time

### Subscriptions Ativas
```typescript
// useMessages - Mensagens específicas de uma conversa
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

// useConversations - Lista de conversas da organização
useEffect(() => {
  const subscription = supabase
    .channel('conversations')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'conversations_crmecoup'
    }, handleConversationChange)
    .subscribe();
    
  return () => subscription.unsubscribe();
}, []);
```

---

## 🔧 Padrões de Desenvolvimento

### 1. Error Handling
```typescript
// Padrão consistente em todos os hooks
const createContact = async (contactData) => {
  try {
    setLoading(true);
    const { data, error } = await supabase
      .from('contacts_crmecoup')
      .insert(contactData)
      .select()
      .single();
      
    if (error) throw error;
    
    await fetchContacts(); // Refresh data
    toast({ title: "Contato criado com sucesso!" });
    return data;
  } catch (err) {
    console.error('Error creating contact:', err);
    toast({ 
      title: "Erro ao criar contato", 
      description: err.message,
      variant: "destructive" 
    });
    throw err;
  } finally {
    setLoading(false);
  }
};
```

### 2. Form Validation
```typescript
// Uso consistente de Zod + React Hook Form
const contactSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  email: z.string().email('Email inválido').optional(),
  phone: z.string().min(10, 'Telefone deve ter pelo menos 10 dígitos').optional()
});

const form = useForm<ContactFormData>({
  resolver: zodResolver(contactSchema),
  defaultValues: { name: '', email: '', phone: '' }
});
```

### 3. Loading States
```typescript
// Estados de loading consistentes
if (loading) return <Skeleton className="h-32" />;
if (error) return <Alert variant="destructive">{error}</Alert>;
if (!data?.length) return <EmptyState />;

return <DataComponent data={data} />;
```

---

## 🚀 Performance e Escalabilidade

### Otimizações Implementadas
1. **React Query**: Cache automático e invalidação inteligente
2. **Lazy Loading**: Componentes carregados sob demanda
3. **Memoization**: `useMemo` e `useCallback` em componentes pesados
4. **Real-time Subscriptions**: Apenas para dados necessários
5. **Debounced Search**: Evita requisições excessivas

### Preparação para Escala
1. **Multi-tenancy**: Isolamento completo por organização
2. **RLS**: Segurança escalável no banco de dados
3. **Edge Functions**: Processamento distribuído
4. **CDN Ready**: Assets estáticos otimizados
5. **Database Indexing**: Índices otimizados para queries frequentes

---

## 📈 Métricas e Monitoramento

### Dashboard Metrics
- **Conversas Ativas**: `SELECT COUNT(*) FROM conversations WHERE status = 'open'`
- **Novos Contatos**: `SELECT COUNT(*) FROM contacts WHERE created_at >= CURRENT_DATE`
- **Deals Fechados**: `SELECT COUNT(*) FROM deals WHERE stage_id IN (SELECT id FROM stages WHERE name ILIKE '%fechad%')`
- **Taxa de Conversão**: Calculada dinamicamente no frontend

### Logs Estruturados
```typescript
// Edge Functions logging
console.log('UazAPI Attempt:', { 
  description, 
  url, 
  headers: { ...headers, Authorization: '[REDACTED]' }, 
  body 
});
console.log('UazAPI Response:', { status, data });
```

---

## 🔮 Roadmap Técnico

### Próximas Implementações
1. **Testes**: Jest + Testing Library + Cypress
2. **Caching Avançado**: Redis para cache distribuído
3. **Monitoring**: Sentry + Analytics
4. **CI/CD**: GitHub Actions + Deploy automático
5. **Micro-frontends**: Separação por domínio
6. **GraphQL**: Substituição gradual do REST
7. **PWA**: Service Workers + Offline support

### Melhorias de Performance
1. **Code Splitting**: Bundles por rota
2. **Virtual Scrolling**: Para listas grandes
3. **Image Optimization**: WebP + lazy loading
4. **Bundle Analysis**: Webpack Bundle Analyzer
5. **Memory Optimization**: Cleanup de subscriptions

---

*Documentação atualizada em: 17 de setembro de 2025*  
*Versão da Arquitetura: 2.0.0*  
*Baseada na análise completa do codebase atual*
