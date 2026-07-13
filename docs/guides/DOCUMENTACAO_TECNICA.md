# Documentação Técnica - InboxCRM Deal Flow

## 📋 Visão Geral do Sistema

O **InboxCRM Deal Flow** é uma aplicação de CRM (Customer Relationship Management) completa que integra gestão de conversas (inbox), contatos, deals e canais de comunicação. A aplicação é construída com React, TypeScript, Supabase e utiliza o design system shadcn/ui.

### Principais Funcionalidades
- ✅ **Inbox**: Gestão centralizada de conversas multi-canal
- ✅ **CRM**: Pipeline de vendas com drag & drop
- ✅ **Pipelines Personalizados**: Sistema completo de múltiplos pipelines com regras automáticas
- ✅ **Sistema de Permissões**: RBAC completo com controle granular
- ✅ **Gestão de Usuários**: Interface completa para gerenciamento de usuários e roles
- ✅ **Contatos**: Gerenciamento completo de contatos
- ✅ **Canais**: Integração com WhatsApp, Email, Instagram, WebChat
- ✅ **Dashboard**: Métricas e ações rápidas
- ✅ **Autenticação**: Sistema completo com Supabase Auth

---

## 🏗️ Arquitetura do Sistema

### Stack Tecnológica

#### Frontend
- **React 18.3.1** - Framework principal
- **TypeScript 5.8.3** - Tipagem estática
- **Vite 5.4.19** - Build tool e dev server
- **React Router DOM 6.30.1** - Roteamento SPA
- **Tailwind CSS 3.4.17** - Framework CSS
- **shadcn/ui** - Componentes UI
- **@tanstack/react-query 5.83.0** - Gerenciamento de estado servidor

#### Backend & Database
- **Supabase** - Backend-as-a-Service
  - PostgreSQL como banco de dados
  - Autenticação integrada
  - Real-time subscriptions
  - Row Level Security (RLS)

#### Bibliotecas Especializadas
- **@dnd-kit** - Drag and drop para pipeline
- **react-hook-form + zod** - Formulários e validação
- **lucide-react** - Ícones
- **date-fns** - Manipulação de datas
- **recharts** - Gráficos e métricas

### Estrutura de Diretórios

```
src/
├── components/           # Componentes React organizados por domínio
│   ├── channels/        # Componentes de canais de comunicação
│   ├── contacts/        # Componentes de gestão de contatos
│   ├── crm/            # Componentes do pipeline CRM
│   ├── inbox/          # Componentes do sistema de mensagens
│   ├── landing/        # Componentes da página inicial
│   ├── layout/         # Layout da aplicação (sidebar, header)
│   └── ui/             # Componentes base do design system
├── contexts/           # Contextos React (Auth)
├── hooks/             # Hooks customizados para cada domínio
├── integrations/      # Integrações externas (Supabase)
├── lib/              # Utilitários e configurações
├── pages/            # Páginas da aplicação
└── assets/           # Recursos estáticos
```

---

## 🗄️ Modelo de Dados

### Entidades Principais

#### 1. **Organizations** (`organizations_crmecoup`)
Representa as organizações/empresas que usam o sistema.
```sql
- id: UUID (PK)
- name: TEXT
- created_at, updated_at: TIMESTAMP
```

#### 2. **Memberships** (`memberships_crmecoup`)
Relaciona usuários com organizações e define permissões.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- user_id: UUID (FK → auth.users)
- role: TEXT (owner, admin, agent, viewer)
```

#### 3. **Contacts** (`contacts_crmecoup`)
Armazena informações dos contatos/clientes.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- name, email, phone: TEXT
- external_id: TEXT
- attributes_json: JSONB
```

#### 4. **Channels** (`channels_crmecoup`)
Define canais de comunicação (WhatsApp, Email, etc.).
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- type: TEXT (whatsapp, email, ig, webchat)
- provider: TEXT
- config_json: JSONB
- is_active: BOOLEAN
```

#### 5. **Conversations** (`conversations_crmecoup`)
Representa conversas entre a organização e contatos.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- channel_id: UUID (FK → channels)
- contact_id: UUID (FK → contacts)
- status: TEXT (open, closed, assigned)
- assignee_id: UUID
- last_message_at: TIMESTAMP
```

#### 6. **Messages** (`messages_crmecoup`)
Mensagens individuais dentro das conversas.
```sql
- id: UUID (PK)
- conversation_id: UUID (FK → conversations)
- direction: TEXT (in, out)
- body: TEXT
- media_url: TEXT
- status: TEXT (queued, sent, delivered, read, failed)
```

#### 7. **Pipelines** (`pipelines_crmecoup`)
Define pipelines de vendas.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- name: TEXT
- is_default: BOOLEAN
```

#### 8. **Stages** (`stages_crmecoup`)
Estágios dentro dos pipelines.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- pipeline_id: UUID (FK → pipelines)
- name: TEXT
- position: INTEGER
```

#### 9. **Deals** (`deals_crmecoup`)
Oportunidades de venda no pipeline.
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations)
- pipeline_id: UUID (FK → pipelines)
- stage_id: UUID (FK → stages)
- contact_id: UUID (FK → contacts)
- conversation_id: UUID (FK → conversations)
- title: TEXT
- value: NUMERIC
- intent: TEXT
- assignee_id: UUID
```

### Relacionamentos Importantes

1. **Organização → Membros**: Uma organização pode ter múltiplos usuários
2. **Contato → Conversas**: Um contato pode ter múltiplas conversas
3. **Conversa → Mensagens**: Uma conversa contém múltiplas mensagens
4. **Deal → Conversa**: Um deal pode ser originado de uma conversa
5. **Pipeline → Stages**: Um pipeline contém múltiplos estágios ordenados

---

## 🔐 Sistema de Autenticação e Segurança

### Autenticação
- **Supabase Auth**: Sistema completo de autenticação
- **Context API**: `AuthContext` gerencia estado de autenticação
- **Protected Routes**: `AppLayout` redireciona usuários não autenticados

### Row Level Security (RLS)
Todas as tabelas implementam RLS baseado em organizações:

```sql
-- Função para verificar acesso à organização
CREATE FUNCTION user_has_org_access_crmecoup(user_id UUID, org_id UUID)
RETURNS BOOLEAN

-- Política aplicada em todas as tabelas
CREATE POLICY "Users can access org data" ON table_name
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
```

### Segurança por Camadas
1. **Frontend**: Validação de formulários com Zod
2. **Transporte**: HTTPS obrigatório
3. **Database**: RLS + Políticas específicas por tabela
4. **API**: Supabase Edge Functions para operações sensíveis

---

## 🎣 Hooks Customizados

### Hooks de Domínio

#### `useAuth()`
- **Localização**: `src/contexts/AuthContext.tsx`
- **Responsabilidade**: Gerenciamento do estado de autenticação
- **Funcionalidades**: Login, logout, estado do usuário, loading

#### `useChannels()`
- **Localização**: `src/hooks/useChannels.ts`
- **Responsabilidade**: CRUD de canais de comunicação
- **Funcionalidades**: 
  - Buscar canais da organização
  - Criar, atualizar, deletar canais
  - Toggle status ativo/inativo
  - Gerenciamento de configurações JSON

#### `useContacts()`
- **Localização**: `src/hooks/useContacts.ts`
- **Responsabilidade**: Gerenciamento de contatos
- **Funcionalidades**: CRUD completo de contatos

#### `useConversations()`
- **Localização**: `src/hooks/useConversations.ts`
- **Responsabilidade**: Gestão de conversas
- **Funcionalidades**:
  - Real-time subscription para conversas
  - CRUD de conversas
  - Atribuição de conversas a agentes
  - Mudança de status (aberta/fechada/atribuída)

#### `useMessages()`
- **Localização**: `src/hooks/useMessages.ts`
- **Responsabilidade**: Sistema de mensagens
- **Funcionalidades**:
  - Real-time para mensagens específicas de conversa
  - Envio de mensagens
  - Controle de status de entrega
  - Marcar como lidas

#### `useDeals()`
- **Localização**: `src/hooks/useDeals.ts`
- **Responsabilidade**: Gestão de deals/oportunidades
- **Funcionalidades**:
  - CRUD de deals
  - Movimentação entre estágios
  - Relacionamento com contatos e conversas

#### `usePipelines()` e `useStages()`
- **Localização**: `src/hooks/usePipelines.ts` e `src/hooks/useStages.ts`
- **Responsabilidade**: Gestão do pipeline de vendas
- **Funcionalidades**: CRUD de pipelines e estágios

---

## 📱 Componentes Principais

### Layout da Aplicação

#### `AppLayout`
- **Localização**: `src/components/layout/AppLayout.tsx`
- **Responsabilidade**: Layout principal da aplicação
- **Funcionalidades**:
  - Verificação de autenticação
  - Sidebar responsiva
  - Breadcrumbs dinâmicos
  - Loading states

#### `AppSidebar`
- **Localização**: `src/components/layout/AppSidebar.tsx`
- **Responsabilidade**: Navegação lateral
- **Funcionalidades**:
  - Menu hierárquico
  - Informações do usuário
  - Dropdown de organizações

### Componentes por Domínio

#### Inbox (`src/components/inbox/`)
- **`ConversationList`**: Lista de conversas com filtros
- **`ChatArea`**: Interface de chat com mensagens em tempo real

#### CRM (`src/components/crm/`)
- **`DealCard`**: Card de deal com drag & drop
- **`DealForm`**: Formulário de criação/edição de deals
- **`DroppableStage`**: Coluna do pipeline (estágio)

#### Contatos (`src/components/contacts/`)
- **`ContactCard`**: Visualização de contato
- **`ContactForm`**: Formulário de contatos
- **`CreateConversationDialog`**: Modal para iniciar conversa

#### Canais (`src/components/channels/`)
- **`ChannelCard`**: Card de canal com status
- **`ChannelForm`**: Configuração de canais
- **`UazApiConfigGuide`**: Guia de configuração específica

---

## 🔄 Fluxos de Dados

### 1. Fluxo de Autenticação
```
Login → Supabase Auth → AuthContext → AppLayout → Verificação → Redirecionamento
```

### 2. Fluxo de Mensagens
```
Nova Mensagem → useMessages → Supabase Insert → Real-time → Atualização UI
```

### 3. Fluxo de Deals
```
Criar Deal → useDeals → Validação → Supabase Insert → Atualização Pipeline
```

### 4. Fluxo de Real-time
```
Mudança no DB → Supabase Realtime → Hook Subscription → State Update → Re-render
```

---

## ⚙️ Configurações e Integrações

### Supabase Configuration
- **Client**: `src/integrations/supabase/client.ts`
- **Types**: `src/integrations/supabase/types.ts` (auto-gerado)
- **URL**: https://YOUR_PROJECT_REF.supabase.co

### Variáveis de Ambiente
```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

### Real-time Subscriptions
Tabelas habilitadas para real-time:
- `messages_crmecoup`
- `conversations_crmecoup`
- `deals_crmecoup`

---

## 🚀 Funcionalidades Edge Functions

### `uazapi-send`
- **Localização**: `supabase/functions/uazapi-send/`
- **Responsabilidade**: Integração com UazAPI para WhatsApp
- **Funcionalidades**: Envio de mensagens via WhatsApp

---

## 📊 Sistema de Métricas

### Dashboard Metrics
- **Conversas Ativas**: Contagem de conversas abertas
- **Novos Contatos**: Contatos criados no período
- **Deals Fechados**: Deals em estágio final
- **Taxa de Conversão**: Percentual de conversão

### Atividades Recentes
Sistema de log de atividades na tabela `activities_crmecoup`.

---

## 🔧 Padrões de Desenvolvimento

### 1. **Organização por Domínio**
- Cada funcionalidade (inbox, crm, contacts) tem seus próprios:
  - Componentes
  - Hooks
  - Types/Interfaces

### 2. **Hooks Pattern**
- Um hook por entidade de domínio
- Encapsulamento da lógica de estado e API
- Reutilização entre componentes

### 3. **Component Composition**
- Componentes pequenos e focados
- Uso de children e render props
- Separação de lógica e apresentação

### 4. **Type Safety**
- Interfaces TypeScript para todas as entidades
- Tipos gerados automaticamente do Supabase
- Validação com Zod nos formulários

### 5. **Error Handling**
- Try/catch em todas as operações async
- Toast notifications para feedback
- Loading states consistentes

---

## 🎯 Próximos Passos e Melhorias

### Funcionalidades Planejadas
1. **Sistema de Tags**: Categorização de conversas e deals
2. **Automação**: Regras CRM para movimentação automática
3. **SLA Policies**: Políticas de tempo de resposta
4. **Relatórios Avançados**: Dashboards customizáveis
5. **Integração Multi-canal**: Mais provedores além do WhatsApp

### Melhorias Técnicas
1. **Caching**: Implementar cache com React Query
2. **Optimistic Updates**: Melhorar UX com atualizações otimistas
3. **Paginação**: Implementar paginação nas listagens
4. **Testes**: Adicionar testes unitários e de integração
5. **Performance**: Lazy loading e code splitting

### Escalabilidade
1. **Multi-tenancy**: Isolamento completo por organização
2. **Backup**: Estratégia de backup automático
3. **Monitoring**: Logs e métricas de performance
4. **CDN**: Distribuição de assets estáticos

---

## 📚 Referências e Recursos

### Documentação Oficial
- [React 18](https://react.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Supabase](https://supabase.com/docs)
- [Tailwind CSS](https://tailwindcss.com/)
- [shadcn/ui](https://ui.shadcn.com/)

### Bibliotecas Utilizadas
- [React Hook Form](https://react-hook-form.com/)
- [Zod](https://zod.dev/)
- [React Query](https://tanstack.com/query/latest)
- [dnd kit](https://dndkit.com/)
- [Lucide Icons](https://lucide.dev/)

---

*Documentação atualizada em: 16 de setembro de 2025*
*Versão: 1.0.0*
