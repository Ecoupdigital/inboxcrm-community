# 🧩 Estrutura de Componentes - InboxCRM Deal Flow

## 📋 Visão Geral

O sistema InboxCRM foi desenvolvido com uma arquitetura de componentes modular, organizada por domínios de negócio e seguindo princípios de reutilização, composição e responsabilidade única. Este documento detalha toda a estrutura de componentes, padrões utilizados e diretrizes de desenvolvimento.

---

## 🏗️ Arquitetura de Componentes

```mermaid
graph TB
    subgraph "Pages Layer"
        PAGES[Pages - Rotas principais]
    end
    
    subgraph "Layout Layer"
        LAYOUT[Layout Components]
        SIDEBAR[Sidebar]
    end
    
    subgraph "Domain Components"
        INBOX[Inbox Components]
        CRM[CRM Components]
        CONTACTS[Contact Components]
        CHANNELS[Channel Components]
        SETTINGS[Settings Components]
        PERMISSIONS[Permission Components]
    end
    
    subgraph "UI Layer"
        SHADCN[shadcn/ui Components]
        CUSTOM[Custom UI Components]
    end
    
    PAGES --> LAYOUT
    PAGES --> INBOX
    PAGES --> CRM
    PAGES --> CONTACTS
    PAGES --> CHANNELS
    PAGES --> SETTINGS
    INBOX --> SHADCN
    CRM --> SHADCN
    CONTACTS --> SHADCN
    CHANNELS --> SHADCN
    SETTINGS --> SHADCN
    SETTINGS --> PERMISSIONS
    PERMISSIONS --> SHADCN
    LAYOUT --> SHADCN
```

---

## 📁 Estrutura Hierárquica Detalhada

### 🎨 Layout Components (`src/components/layout/`)

#### `AppLayout.tsx`
**Responsabilidade**: Layout principal da aplicação autenticada
```typescript
interface AppLayoutProps {
  children: React.ReactNode;
  title: string;
  breadcrumbs?: Array<{ title: string; href?: string }>;
}

// Funcionalidades:
// ✅ Verificação de autenticação
// ✅ Sidebar responsiva
// ✅ Breadcrumbs dinâmicos
// ✅ Loading states
// ✅ Redirecionamento para login se não autenticado
```

**Estrutura**:
```jsx
<div className="min-h-screen bg-background">
  <SidebarProvider>
    <AppSidebar />
    <SidebarInset>
      <header>
        <SidebarTrigger />
        <Separator />
        <Breadcrumb />
      </header>
      <main>{children}</main>
    </SidebarInset>
  </SidebarProvider>
</div>
```

#### `AppSidebar.tsx`
**Responsabilidade**: Navegação lateral com menu hierárquico
```typescript
// Funcionalidades:
// ✅ Menu hierárquico por seção
// ✅ Informações do usuário
// ✅ Dropdown de organizações
// ✅ Indicadores de status
// ✅ Responsividade mobile
```

**Estrutura do Menu**:
```typescript
const menuItems = [
  {
    title: "Dashboard",
    icon: LayoutDashboard,
    href: "/app"
  },
  {
    title: "Inbox",
    icon: MessageSquare,
    href: "/app/inbox",
    badge: unreadCount
  },
  {
    title: "CRM",
    icon: BarChart3,
    href: "/app/crm"
  },
  {
    title: "Contatos",
    icon: Users,
    href: "/app/contacts"
  },
  {
    title: "Canais",
    icon: Settings,
    href: "/app/channels"
  }
];
```

---

### 💬 Inbox Components (`src/components/inbox/`)

#### `ChatArea.tsx`
**Responsabilidade**: Interface principal de chat com mensagens em tempo real

**Props Interface**:
```typescript
interface ChatAreaProps {
  conversation: Conversation;
  messages: Message[];
  loading: boolean;
  onSendMessage: (body: string) => void;
  onAssignConversation: (assigneeId: string) => void;
  onUnassignConversation: () => void;
  onCloseConversation: () => void;
  onReopenConversation: () => void;
  currentUserId?: string;
}
```

**Funcionalidades Principais**:
- ✅ **Chat Interface**: Lista de mensagens com scroll automático
- ✅ **Envio de Texto**: Input com emoji picker
- ✅ **Gravação de Áudio**: Integração com `useAudioRecorder`
- ✅ **Upload de Mídia**: Drag & drop para arquivos
- ✅ **Status de Mensagens**: Indicadores visuais (enviado, entregue, lido)
- ✅ **Atribuição**: Atribuir/desatribuir conversas a agentes
- ✅ **Ações Rápidas**: Fechar/reabrir conversas

**Estrutura de Estado**:
```typescript
const [message, setMessage] = useState('');
const [showEmojiPicker, setShowEmojiPicker] = useState(false);
const [isRecording, setIsRecording] = useState(false);
const [dragActive, setDragActive] = useState(false);
```

**Componentes Internos**:
```jsx
// Header da conversa
<ConversationHeader 
  conversation={conversation}
  onAssign={onAssignConversation}
  onClose={onCloseConversation}
/>

// Lista de mensagens
<MessageList 
  messages={messages}
  loading={loading}
  currentUserId={currentUserId}
/>

// Input de mensagem
<MessageInput
  value={message}
  onChange={setMessage}
  onSend={handleSend}
  onEmojiSelect={handleEmojiSelect}
  isRecording={isRecording}
  onStartRecording={startRecording}
  onStopRecording={stopRecording}
/>
```

#### `ConversationList.tsx`
**Responsabilidade**: Lista de conversas com filtros e busca

**Funcionalidades**:
- ✅ **Lista Paginada**: Scroll infinito ou paginação
- ✅ **Filtros**: Por status, canal, agente atribuído
- ✅ **Busca**: Por nome do contato ou conteúdo
- ✅ **Real-time**: Atualização automática de novas conversas
- ✅ **Indicadores**: Mensagens não lidas, última atividade

**Estrutura**:
```jsx
<div className="conversation-list">
  <ConversationFilters 
    filters={filters}
    onFilterChange={setFilters}
  />
  <ConversationSearch 
    query={searchQuery}
    onQueryChange={setSearchQuery}
  />
  <ScrollArea className="flex-1">
    {conversations.map(conversation => (
      <ConversationItem 
        key={conversation.id}
        conversation={conversation}
        isSelected={selectedId === conversation.id}
        onClick={() => onSelect(conversation.id)}
      />
    ))}
  </ScrollArea>
</div>
```

#### `MicrophonePermissionDialog.tsx` & `BrowserSupportDialog.tsx`
**Responsabilidade**: Diálogos de verificação de permissões e suporte

---

### 💼 CRM Components (`src/components/crm/`)

#### `DealCard.tsx`
**Responsabilidade**: Card de deal com funcionalidade drag & drop

**Props Interface**:
```typescript
interface DealCardProps {
  deal: Deal;
  onEdit: (deal: Deal) => void;
  onDelete: (dealId: string) => void;
  isDragging?: boolean;
}
```

**Funcionalidades**:
- ✅ **Drag & Drop**: Integração com `@dnd-kit`
- ✅ **Informações do Deal**: Título, valor, contato, assignee
- ✅ **Ações Rápidas**: Editar, deletar, visualizar detalhes
- ✅ **Status Visual**: Cores por estágio, indicadores de prioridade
- ✅ **Avatar do Contato**: Imagem ou iniciais

**Estrutura**:
```jsx
<Card className={cn(
  "deal-card cursor-grab",
  isDragging && "opacity-50 rotate-2"
)}>
  <CardHeader className="pb-2">
    <div className="flex items-center justify-between">
      <Badge variant="secondary">{deal.intent}</Badge>
      <DropdownMenu>
        <DropdownMenuTrigger>
          <MoreVertical className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => onEdit(deal)}>
            Editar
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onDelete(deal.id)}>
            Excluir
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <CardTitle className="text-sm">{deal.title}</CardTitle>
  </CardHeader>
  <CardContent>
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Valor</span>
        <span className="font-medium">
          {new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
          }).format(deal.value)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Avatar className="h-6 w-6">
          <AvatarFallback>
            {deal.contact?.name?.charAt(0)}
          </AvatarFallback>
        </Avatar>
        <span className="text-xs text-muted-foreground">
          {deal.contact?.name}
        </span>
      </div>
    </div>
  </CardContent>
</Card>
```

#### `DroppableStage.tsx`
**Responsabilidade**: Coluna do pipeline que aceita drop de deals

**Props Interface**:
```typescript
interface DroppableStageProps {
  stage: Stage;
  deals: Deal[];
  onDealEdit: (deal: Deal) => void;
  onDealDelete: (dealId: string) => void;
}
```

**Funcionalidades**:
- ✅ **Drop Zone**: Área de drop para deals
- ✅ **Contador**: Número de deals no estágio
- ✅ **Scroll Vertical**: Lista scrollável de deals
- ✅ **Indicadores Visuais**: Feedback visual durante drag

#### `DealForm.tsx`
**Responsabilidade**: Formulário de criação/edição de deals

**Validação com Zod**:
```typescript
const dealSchema = z.object({
  title: z.string().min(1, 'Título é obrigatório'),
  value: z.number().min(0, 'Valor deve ser positivo'),
  contact_id: z.string().min(1, 'Contato é obrigatório'),
  stage_id: z.string().min(1, 'Estágio é obrigatório'),
  intent: z.string().optional(),
  assignee_id: z.string().optional()
});
```

#### 🚀 **NOVOS COMPONENTES - Sistema de Pipelines Personalizados (2024)**

#### `PipelineCreateDialog.tsx`
**Responsabilidade**: Modal para criação de novos pipelines

**Props Interface**:
```typescript
interface PipelineCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPipelineCreated: () => void;
}
```

**Funcionalidades**:
- ✅ **Formulário de Criação**: Nome e configuração de pipeline padrão
- ✅ **Validação Zod**: Validação robusta de dados
- ✅ **Estágios Automáticos**: Criação de 5 estágios padrão
- ✅ **Feedback Visual**: Toast de sucesso e atualização automática

#### `PipelineConfigDialog.tsx`
**Responsabilidade**: Interface completa para configuração de pipelines

**Props Interface**:
```typescript
interface PipelineConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pipeline: Pipeline | null;
  onUpdatePipeline: (id: string, updates: Partial<Pipeline>) => void;
  onCreateStage: (stageData: StageData) => void;
  onUpdateStage: (id: string, updates: Partial<Stage>) => void;
  onDeleteStage: (id: string) => void;
}
```

**Funcionalidades**:
- ✅ **Gestão de Pipeline**: Renomear e definir como padrão
- ✅ **Gestão de Estágios**: CRUD completo de estágios
- ✅ **Reordenação**: Drag & drop para reordenar estágios
- ✅ **Validações**: Prevenção de exclusão de estágios com deals

#### `PipelineRuleCard.tsx`
**Responsabilidade**: Card para exibição e gestão de regras de pipeline

**Props Interface**:
```typescript
interface PipelineRuleCardProps {
  rule: PipelineRule;
  onEdit: (rule: PipelineRule) => void;
  onDelete: (ruleId: string) => void;
  onToggleActive: (ruleId: string) => void;
  onTest: (rule: PipelineRule) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}
```

**Funcionalidades**:
- ✅ **Status Visual**: Indicadores de regra ativa/inativa
- ✅ **Controle de Prioridade**: Mover regras para cima/baixo
- ✅ **Teste de Regras**: Interface para testar lógica
- ✅ **Ações Rápidas**: Editar, excluir, ativar/desativar

#### `PipelineRuleForm.tsx`
**Responsabilidade**: Formulário avançado para criação/edição de regras

**Schema de Validação**:
```typescript
const pipelineRuleSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  description: z.string().optional(),
  priority: z.number().min(0).max(100),
  target_pipeline_id: z.string().min(1),
  target_stage_id: z.string().optional(),
  conditions: z.object({
    channel_type: z.string().optional(),
    keywords: z.string().optional(),
    business_hours_only: z.boolean().optional(),
    contact_phone_required: z.boolean().optional()
  })
});
```

**Funcionalidades**:
- ✅ **Condições Flexíveis**: Múltiplos critérios configuráveis
- ✅ **Seleção de Destino**: Pipeline e estágio de destino
- ✅ **Priorização**: Sistema de prioridades numérico
- ✅ **Validação Avançada**: Validação em tempo real

#### `PipelineTestDialog.tsx`
**Responsabilidade**: Interface para teste de regras com dados simulados

**Funcionalidades**:
- ✅ **Simulação de Cenários**: Testa regras com dados fictícios
- ✅ **Resultados Visuais**: Exibe qual regra seria aplicada
- ✅ **Feedback Imediato**: Validação de lógica de regras
- ✅ **Debugging**: Ajuda a identificar problemas nas regras

---

### 👥 Contact Components (`src/components/contacts/`)

#### `ContactCard.tsx`
**Responsabilidade**: Visualização de contato em formato card

**Funcionalidades**:
- ✅ **Avatar**: Imagem ou iniciais do contato
- ✅ **Informações**: Nome, email, telefone
- ✅ **Ações**: Editar, deletar, iniciar conversa
- ✅ **Badges**: Indicadores de status ou tags
- ✅ **Última Atividade**: Data da última interação

#### `ContactForm.tsx`
**Responsabilidade**: Formulário completo de contatos

**Campos do Formulário**:
```typescript
interface ContactFormData {
  name: string;
  email?: string;
  phone?: string;
  external_id?: string;
  attributes_json?: Record<string, any>;
}
```

**Validação**:
```typescript
const contactSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  email: z.string().email('Email inválido').optional().or(z.literal('')),
  phone: z.string().min(10, 'Telefone deve ter pelo menos 10 dígitos').optional().or(z.literal(''))
});
```

#### `CreateConversationDialog.tsx`
**Responsabilidade**: Modal para iniciar nova conversa com contato

---

### 🔌 Channel Components (`src/components/channels/`)

#### `ChannelCard.tsx`
**Responsabilidade**: Card de canal com status e configurações

**Funcionalidades**:
- ✅ **Status Indicator**: Ativo/inativo com toggle
- ✅ **Provider Icon**: Ícone específico do provedor
- ✅ **Configurações**: Acesso rápido às configurações
- ✅ **Estatísticas**: Mensagens enviadas, taxa de sucesso
- ✅ **Teste de Conectividade**: Verificação de saúde

#### `ChannelForm.tsx`
**Responsabilidade**: Formulário de configuração de canais

**Estrutura com Tabs**:
```jsx
<Tabs value={selectedProvider} onValueChange={setSelectedProvider}>
  <TabsList>
    <TabsTrigger value="UazAPI">WhatsApp (UazAPI)</TabsTrigger>
    <TabsTrigger value="Email">Email</TabsTrigger>
    <TabsTrigger value="Instagram">Instagram</TabsTrigger>
  </TabsList>
  
  <TabsContent value="UazAPI">
    <UazApiConfigForm />
  </TabsContent>
  
  <TabsContent value="Email">
    <EmailConfigForm />
  </TabsContent>
</Tabs>
```

#### `UazApiConfigGuide.tsx`
**Responsabilidade**: Guia passo-a-passo para configuração UazAPI

**Estrutura**:
```jsx
<div className="config-guide">
  <h3>Configuração UazAPI WhatsApp</h3>
  <div className="steps">
    <Step number={1}>
      <StepTitle>Criar Conta na UazAPI</StepTitle>
      <StepContent>
        Acesse <a href="https://uazapi.com">uazapi.com</a> e crie sua conta...
      </StepContent>
    </Step>
    
    <Step number={2}>
      <StepTitle>Obter Token da API</StepTitle>
      <StepContent>
        No painel da UazAPI, vá em Configurações > API...
      </StepContent>
    </Step>
  </div>
</div>
```

#### `UazApiErrorDialog.tsx`
**Responsabilidade**: Diálogo de erros detalhados da UazAPI

---

### 🏠 Landing Components (`src/components/landing/`)

#### `Hero.tsx`
**Responsabilidade**: Seção principal da landing page

#### `Features.tsx`
**Responsabilidade**: Lista de funcionalidades do sistema

**Estrutura de Features**:
```typescript
const features = [
  {
    icon: MessageSquare,
    title: "Inbox Unificado",
    description: "Centralize WhatsApp, Instagram, Email...",
    color: "text-primary",
    bgColor: "bg-primary/10"
  },
  // ... mais features
];
```

#### `Navbar.tsx` & `Footer.tsx`
**Responsabilidade**: Navegação e rodapé da página pública

---

## 🧩 UI Components (`src/components/ui/`)

### Sistema shadcn/ui

O projeto utiliza o sistema de componentes **shadcn/ui**, que fornece componentes acessíveis e customizáveis baseados em **Radix UI** e estilizados com **Tailwind CSS**.

#### Componentes Base Utilizados:
```typescript
// Formulários
Button, Input, Label, Textarea, Select, Checkbox, Switch, RadioGroup

// Layout
Card, Separator, Tabs, Accordion, Collapsible

// Feedback
Dialog, Alert, Toast, Progress, Skeleton

// Navegação
Breadcrumb, Dropdown, Popover, Tooltip

// Data Display
Table, Badge, Avatar, Calendar

// Especializados
Command, ScrollArea, Resizable, Carousel
```

#### Customizações Principais:
```css
/* Variáveis CSS customizadas */
:root {
  --primary: 221 83% 53%;
  --primary-foreground: 210 40% 98%;
  --secondary: 210 40% 96%;
  --accent: 210 40% 94%;
  /* ... mais variáveis */
}
```

---

## 🎣 Integração com Hooks

### Padrão de Integração
Todos os componentes de domínio seguem o padrão de integração com hooks customizados:

```typescript
// Exemplo: ContactCard.tsx
function ContactCard({ contact, onEdit, onDelete }) {
  const { deleteContact } = useContacts();
  const { toast } = useToast();
  
  const handleDelete = async () => {
    try {
      await deleteContact(contact.id);
      toast({ title: "Contato excluído com sucesso!" });
      onDelete?.(contact.id);
    } catch (error) {
      toast({
        title: "Erro ao excluir contato",
        description: error.message,
        variant: "destructive"
      });
    }
  };
  
  return (
    <Card>
      {/* UI do componente */}
    </Card>
  );
}
```

### Hooks Utilizados por Componente:

| Componente | Hooks Principais |
|------------|------------------|
| `ChatArea` | `useMessages`, `useConversations`, `useAudioRecorder` |
| `DealCard` | `useDeals`, `useToast` |
| `ContactForm` | `useContacts`, `useForm` (react-hook-form) |
| `ChannelCard` | `useChannels`, `useToast` |
| `ConversationList` | `useConversations`, `useMobile` |

---

## 📱 Responsividade e Mobile

### Breakpoints Utilizados:
```css
/* Tailwind CSS breakpoints */
sm: 640px    /* Tablet */
md: 768px    /* Desktop small */
lg: 1024px   /* Desktop */
xl: 1280px   /* Desktop large */
2xl: 1536px  /* Desktop extra large */
```

### Componentes Responsivos:

#### `AppSidebar`
```jsx
// Mobile: Drawer overlay
// Desktop: Sidebar fixa
<SidebarProvider>
  <AppSidebar className={cn(
    "transition-transform",
    isMobile ? "fixed inset-y-0 left-0 z-50" : "relative"
  )} />
</SidebarProvider>
```

#### `ChatArea`
```jsx
// Mobile: Stack vertical
// Desktop: Layout horizontal
<div className={cn(
  "flex",
  isMobile ? "flex-col" : "flex-row"
)}>
  <ConversationList className={cn(
    isMobile ? "h-1/3" : "w-1/3"
  )} />
  <ChatArea className={cn(
    isMobile ? "h-2/3" : "w-2/3"
  )} />
</div>
```

### ⚙️ Settings Components (`src/components/settings/`)

#### `UserManagement.tsx`
**Responsabilidade**: Interface principal para gerenciamento de usuários

**Funcionalidades**:
- ✅ **Lista de Usuários**: Visualização em tabela com filtros
- ✅ **Adicionar Usuário**: Dialog para criação de novos usuários
- ✅ **Editar Permissões**: Modificação de roles e permissões específicas
- ✅ **Status Management**: Ativar/desativar usuários
- ✅ **Busca e Filtros**: Por nome, email, role

#### `RoleManagement.tsx`
**Responsabilidade**: Gerenciamento de roles/funções customizados

**Funcionalidades**:
- ✅ **CRUD de Roles**: Criar, editar, deletar funções
- ✅ **Permissões Granulares**: Seleção detalhada de permissões
- ✅ **Roles Pré-definidos**: Owner, Administrator, Agent, Viewer
- ✅ **Roles Customizados**: Criação de funções específicas

#### `PipelineSettings.tsx`
**Responsabilidade**: Configurações de pipelines movidas das configurações principais

**Funcionalidades**:
- ✅ **Gestão de Regras**: Interface completa para regras de automação
- ✅ **Configuração de Pipelines**: Criação e edição de pipelines
- ✅ **Controle de Acesso**: Restrito apenas para administradores
- ✅ **Estatísticas**: Métricas de performance das regras

#### `UserProfileForm.tsx`
**Responsabilidade**: Formulário de perfil do usuário

**Funcionalidades**:
- ✅ **Dados Pessoais**: Nome, email, telefone, cargo
- ✅ **Avatar**: Upload e gerenciamento de imagem
- ✅ **Sincronização**: Integração com `profiles_crmecoup`
- ✅ **Validação**: Formulário com validação em tempo real

### 🔐 Permission Components (`src/components/permissions/`)

#### `PermissionGuard.tsx`
**Responsabilidade**: Componente de proteção baseado em permissões

**Uso**:
```tsx
<PermissionGuard permission="conversations.assign">
  <Button>Atribuir Conversa</Button>
</PermissionGuard>
```

**Funcionalidades**:
- ✅ **Renderização Condicional**: Mostra/oculta baseado em permissões
- ✅ **Multiple Permissions**: Suporte a múltiplas permissões
- ✅ **Fallback Component**: Componente alternativo quando sem permissão
- ✅ **Role-based**: Integração com sistema de roles

---

## 🎨 Padrões de Design

### 1. **Atomic Design**
```
Atoms (Básicos)
├── Button, Input, Badge
├── Avatar, Icon, Separator

Molecules (Compostos)
├── SearchInput, FormField
├── MessageBubble, ContactInfo

Organisms (Complexos)
├── ContactCard, DealCard
├── ConversationList, ChatArea

Templates (Layout)
├── AppLayout, PageLayout

Pages (Instâncias)
├── Dashboard, Inbox, CRM
```

### 2. **Composição vs Herança**
```typescript
// ✅ Composição preferida
function ContactCard({ contact, actions, children }) {
  return (
    <Card>
      <ContactInfo contact={contact} />
      {actions && <CardActions>{actions}</CardActions>}
      {children}
    </Card>
  );
}

// ❌ Herança evitada
class BaseCard extends Component {
  // Evitamos herança de classes
}
```

### 3. **Render Props Pattern**
```typescript
function DataFetcher({ render, ...props }) {
  const { data, loading, error } = useQuery(props);
  
  return render({ data, loading, error });
}

// Uso
<DataFetcher 
  query="contacts"
  render={({ data, loading }) => (
    loading ? <Skeleton /> : <ContactList contacts={data} />
  )}
/>
```

---

## 🔄 Estados e Ciclo de Vida

### Estados Comuns nos Componentes:

#### 1. **Loading States**
```typescript
const [loading, setLoading] = useState(true);
const [submitting, setSubmitting] = useState(false);

// UI
if (loading) return <Skeleton className="h-32" />;
if (submitting) return <Button disabled>Salvando...</Button>;
```

#### 2. **Error States**
```typescript
const [error, setError] = useState<string | null>(null);

// UI
if (error) {
  return (
    <Alert variant="destructive">
      <AlertCircle className="h-4 w-4" />
      <AlertTitle>Erro</AlertTitle>
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  );
}
```

#### 3. **Empty States**
```typescript
if (!data?.length) {
  return (
    <div className="text-center py-12">
      <Users className="h-12 w-12 mx-auto text-muted-foreground" />
      <h3 className="mt-2 text-sm font-semibold">Nenhum contato</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Comece adicionando um novo contato.
      </p>
      <Button onClick={onAddContact} className="mt-4">
        Adicionar Contato
      </Button>
    </div>
  );
}
```

---

## 🧪 Testes de Componentes

### Estrutura de Testes (Planejada):
```typescript
// ContactCard.test.tsx
describe('ContactCard', () => {
  const mockContact = {
    id: '1',
    name: 'João Silva',
    email: 'joao@example.com',
    phone: '11999999999'
  };
  
  it('renders contact information correctly', () => {
    render(<ContactCard contact={mockContact} />);
    
    expect(screen.getByText('João Silva')).toBeInTheDocument();
    expect(screen.getByText('joao@example.com')).toBeInTheDocument();
  });
  
  it('calls onEdit when edit button is clicked', () => {
    const onEdit = jest.fn();
    render(<ContactCard contact={mockContact} onEdit={onEdit} />);
    
    fireEvent.click(screen.getByRole('button', { name: /editar/i }));
    expect(onEdit).toHaveBeenCalledWith(mockContact);
  });
});
```

---

## 📊 Performance e Otimização

### Otimizações Implementadas:

#### 1. **React.memo para Componentes Puros**
```typescript
const ContactCard = React.memo(({ contact, onEdit, onDelete }) => {
  // Componente só re-renderiza se props mudarem
  return <Card>...</Card>;
});
```

#### 2. **useMemo para Cálculos Pesados**
```typescript
const expensiveValue = useMemo(() => {
  return contacts.filter(c => c.status === 'active').length;
}, [contacts]);
```

#### 3. **useCallback para Handlers**
```typescript
const handleEdit = useCallback((contact) => {
  onEdit(contact);
}, [onEdit]);
```

#### 4. **Lazy Loading de Componentes**
```typescript
const DealForm = lazy(() => import('./DealForm'));

// Uso com Suspense
<Suspense fallback={<Skeleton />}>
  <DealForm />
</Suspense>
```

---

## 🔧 Debugging e Desenvolvimento

### React DevTools
```typescript
// Nomes de display para debugging
ContactCard.displayName = 'ContactCard';
DealCard.displayName = 'DealCard';
```

### PropTypes (Desenvolvimento)
```typescript
// Em desenvolvimento, usar interfaces TypeScript
interface ContactCardProps {
  contact: Contact;
  onEdit?: (contact: Contact) => void;
  onDelete?: (contactId: string) => void;
  className?: string;
}
```

### Error Boundaries
```typescript
class ComponentErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  
  static getDerivedStateFromError(error) {
    return { hasError: true };
  }
  
  render() {
    if (this.state.hasError) {
      return (
        <Alert variant="destructive">
          <AlertTitle>Algo deu errado</AlertTitle>
          <AlertDescription>
            Este componente encontrou um erro inesperado.
          </AlertDescription>
        </Alert>
      );
    }
    
    return this.props.children;
  }
}
```

---

## 🚀 Diretrizes de Desenvolvimento

### 1. **Convenções de Nomenclatura**
```typescript
// Componentes: PascalCase
ContactCard, DealForm, ChatArea

// Props: camelCase
onEdit, isLoading, contactData

// Handlers: handle + Action
handleSubmit, handleEdit, handleDelete

// Estados: descriptive names
const [isSubmitting, setIsSubmitting] = useState(false);
const [selectedContact, setSelectedContact] = useState(null);
```

### 2. **Estrutura de Arquivos**
```
ComponentName/
├── index.ts          # Export principal
├── ComponentName.tsx # Implementação
├── ComponentName.test.tsx # Testes
├── ComponentName.stories.tsx # Storybook
└── types.ts          # Tipos específicos
```

### 3. **Props Interface**
```typescript
// Interface sempre exportada
export interface ContactCardProps {
  contact: Contact;
  onEdit?: (contact: Contact) => void;
  onDelete?: (contactId: string) => void;
  className?: string;
  children?: React.ReactNode;
}

// Componente com interface
export function ContactCard({ 
  contact, 
  onEdit, 
  onDelete, 
  className,
  children 
}: ContactCardProps) {
  // Implementação
}
```

### 4. **Documentação JSDoc**
```typescript
/**
 * Card component for displaying contact information
 * 
 * @param contact - The contact object to display
 * @param onEdit - Callback when edit button is clicked
 * @param onDelete - Callback when delete button is clicked
 * @param className - Additional CSS classes
 */
export function ContactCard({ contact, onEdit, onDelete, className }: ContactCardProps) {
  // Implementação
}
```

---

## 🔮 Roadmap de Componentes

### Novos Componentes Planejados:
1. **`DataTable`** - Tabela avançada com filtros e ordenação
2. **`KanbanBoard`** - Board genérico para drag & drop
3. **`MediaViewer`** - Visualizador de mídia (imagens, vídeos)
4. **`NotificationCenter`** - Centro de notificações
5. **`CommandPalette`** - Paleta de comandos (Cmd+K)
6. **`QuickActions`** - Ações rápidas contextuais

### Melhorias Planejadas:
1. **Accessibility (a11y)** - Melhorar suporte a leitores de tela
2. **Internationalization (i18n)** - Suporte a múltiplos idiomas
3. **Theme System** - Sistema de temas mais robusto
4. **Animation Library** - Animações consistentes
5. **Component Library** - Storybook para documentação visual

---

*Documentação atualizada em: 17 de setembro de 2025*  
*Versão dos Componentes: 2.0.0*  
*Baseada na estrutura atual do sistema*
