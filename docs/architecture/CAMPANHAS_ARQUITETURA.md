# 🏗️ Arquitetura do Sistema de Campanhas

## 📋 Visão Geral

O sistema de campanhas foi projetado com uma arquitetura modular e escalável, seguindo princípios de separação de responsabilidades, reutilização de código e manutenibilidade. A arquitetura é baseada em camadas bem definidas que facilitam o desenvolvimento, teste e manutenção.

---

## 🎯 Princípios Arquiteturais

### 🔧 Separação de Responsabilidades
- **UI Layer**: Componentes React para interface do usuário
- **Business Logic**: Hooks customizados para lógica de negócio
- **Data Layer**: Serviços e integrações com banco de dados
- **Integration Layer**: Edge Functions e APIs externas

### 🔄 Fluxo Unidirecional de Dados
- Estado centralizado nos hooks
- Props drilling minimizado
- Eventos bem definidos para comunicação
- Imutabilidade de dados

### 🧩 Modularidade
- Componentes reutilizáveis
- Hooks especializados
- Serviços independentes
- Tipos compartilhados

---

## 📁 Estrutura de Camadas

### 🎨 **Camada de Apresentação (UI Layer)**

#### **Componentes Principais**

##### `CampaignCard.tsx`
```typescript
interface CampaignCardProps {
  campaign: Campaign;
  onEdit: (campaign: Campaign) => void;
  onDelete: (campaign: Campaign) => void;
  onStart: (campaign: Campaign) => void;
  onPause: (campaign: Campaign) => void;
  onResume: (campaign: Campaign) => void;
  onCancel: (campaign: Campaign) => void;
  onViewStats: (campaign: Campaign) => void;
}
```

**Responsabilidades:**
- Exibição visual da campanha
- Ações contextuais (editar, pausar, etc.)
- Indicadores de status e progresso
- Métricas em tempo real

**Características:**
- Design responsivo
- Estados de loading
- Validação de permissões
- Feedback visual

##### `CampaignForm.tsx`
```typescript
interface CampaignFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CampaignFormData) => Promise<void>;
  campaign?: Campaign;
  loading?: boolean;
}
```

**Responsabilidades:**
- Criação e edição de campanhas
- Validação de dados
- Preview de mensagens
- Seleção de contatos

**Características:**
- Formulário multi-aba
- Validação em tempo real
- Preview dinâmico
- Upload de mídia

##### `Campaigns.tsx` (Página Principal)
```typescript
export default function Campaigns() {
  // Estado local
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<CampaignStatus | 'all'>('all');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  
  // Hooks de negócio
  const { campaigns, loading, error, createCampaign, ... } = useCampaigns();
  const { channels } = useChannels();
  const { hasPermission } = usePermissions();
  
  // Handlers
  const handleCreateCampaign = async (data: CampaignFormData) => { ... };
  const handleUpdateCampaign = async (data: CampaignFormData) => { ... };
  // ... outros handlers
}
```

**Responsabilidades:**
- Orquestração de componentes
- Gerenciamento de estado da página
- Filtros e busca
- Métricas gerais

### 🧠 **Camada de Lógica de Negócio (Business Logic Layer)**

#### **useCampaigns Hook**
```typescript
export function useCampaigns(filters?: CampaignFilters, sort?: CampaignSort) {
  // Estado interno
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Funções de negócio
  const createCampaign = async (campaignData: CreateCampaignData) => { ... };
  const updateCampaign = async (id: string, campaignData: UpdateCampaignData) => { ... };
  const deleteCampaign = async (id: string) => { ... };
  const startCampaign = async (id: string) => { ... };
  const pauseCampaign = async (id: string) => { ... };
  const resumeCampaign = async (id: string) => { ... };
  const cancelCampaign = async (id: string) => { ... };
  
  return {
    campaigns,
    loading,
    error,
    createCampaign,
    updateCampaign,
    deleteCampaign,
    startCampaign,
    pauseCampaign,
    resumeCampaign,
    cancelCampaign,
    fetchMessages,
    fetchStats,
    refetch
  };
}
```

**Responsabilidades:**
- Gerenciamento de estado das campanhas
- Operações CRUD
- Controle de execução
- Cálculo de métricas
- Integração com APIs

**Características:**
- Estado centralizado
- Operações assíncronas
- Tratamento de erros
- Cache inteligente
- Debounce de operações

### 💾 **Camada de Dados (Data Layer)**

#### **Integração com Supabase**
```typescript
// Cliente Supabase configurado
import { supabase } from '@/integrations/supabase/client';

// Operações de banco de dados
const { data, error } = await supabase
  .from('campaigns_crmecoup')
  .select(`
    *,
    channels_crmecoup (
      id,
      type,
      provider,
      is_active
    ),
    campaign_stats_crmecoup (
      sent_count,
      delivered_count,
      read_count,
      replied_count,
      failed_count
    )
  `)
  .eq('org_id', orgId);
```

**Responsabilidades:**
- Comunicação com banco de dados
- Aplicação de filtros RLS
- Transformação de dados
- Cache de consultas

#### **Serviços Especializados**
```typescript
// uazApiService.ts
export class UazApiService {
  static async sendMessage(data: SendMessageData) {
    // Integração com UAZ API
  }
  
  static async uploadMedia(file: File) {
    // Upload de mídia
  }
}
```

### 🌐 **Camada de Integração (Integration Layer)**

#### **Edge Functions**

##### `campaigns-process/index.ts`
```typescript
interface CampaignProcessRequest {
  action: 'start_campaign' | 'pause_campaign' | 'resume_campaign' | 'cancel_campaign' | 'process_message';
  campaign_id?: string;
  message_id?: string;
}

async function startCampaign(supabaseClient: any, campaignId: string) {
  // 1. Buscar dados da campanha
  // 2. Validar status
  // 3. Buscar contatos via filtros
  // 4. Processar template
  // 5. Criar mensagens individuais
  // 6. Iniciar processamento sequencial
  // 7. Atualizar estatísticas
}
```

**Responsabilidades:**
- Processamento assíncrono
- Integração com APIs externas
- Gerenciamento de filas
- Controle de execução

---

## 🔄 Fluxo de Dados Detalhado

### 📊 **Criação de Campanha**

```mermaid
sequenceDiagram
    participant U as Usuário
    participant F as CampaignForm
    participant H as useCampaigns
    participant S as Supabase
    participant E as Edge Function
    
    U->>F: Preenche formulário
    F->>F: Valida dados
    F->>H: createCampaign(data)
    H->>S: INSERT campaign
    S-->>H: campaign_id
    H->>S: INSERT filters
    S-->>H: success
    H-->>F: campaign created
    F-->>U: Sucesso
```

### 🚀 **Inicialização de Campanha**

```mermaid
sequenceDiagram
    participant U as Usuário
    participant C as CampaignCard
    participant H as useCampaigns
    participant E as Edge Function
    participant A as UAZ API
    participant S as Supabase
    
    U->>C: Clica "Iniciar"
    C->>H: startCampaign(id)
    H->>E: POST /campaigns-process
    E->>S: Busca campanha
    E->>S: Busca contatos
    E->>E: Processa template
    E->>S: Cria mensagens
    E->>A: Envia mensagem 1
    A-->>E: success
    E->>S: Atualiza estatísticas
    E-->>H: success
    H-->>C: Status atualizado
```

### 📈 **Atualização de Estatísticas**

```mermaid
sequenceDiagram
    participant E as Edge Function
    participant S as Supabase
    participant H as useCampaigns
    participant C as CampaignCard
    
    E->>S: Atualiza campaign_stats
    S->>S: Trigger atualiza campanha
    S-->>H: Real-time subscription
    H->>H: Recalcula métricas
    H-->>C: Re-render com novos dados
```

---

## 🧩 Padrões de Design Utilizados

### 🏭 **Factory Pattern**
```typescript
// Criação de diferentes tipos de filtros
class FilterFactory {
  static createFilter(type: FilterType, config: FilterConfig): CampaignFilter {
    switch (type) {
      case 'deals':
        return new DealsFilter(config);
      case 'contacts':
        return new ContactsFilter(config);
      case 'tags':
        return new TagsFilter(config);
      default:
        throw new Error('Tipo de filtro não suportado');
    }
  }
}
```

### 🎯 **Observer Pattern**
```typescript
// Atualizações em tempo real via Supabase subscriptions
useEffect(() => {
  const subscription = supabase
    .channel('campaigns')
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'campaigns_crmecoup'
    }, (payload) => {
      // Atualizar estado local
      setCampaigns(prev => updateCampaigns(prev, payload));
    })
    .subscribe();
    
  return () => subscription.unsubscribe();
}, []);
```

### 🔄 **Command Pattern**
```typescript
// Ações de campanha como comandos
interface CampaignCommand {
  execute(): Promise<void>;
  undo(): Promise<void>;
}

class StartCampaignCommand implements CampaignCommand {
  constructor(private campaignId: string, private campaignsService: CampaignsService) {}
  
  async execute() {
    await this.campaignsService.startCampaign(this.campaignId);
  }
  
  async undo() {
    await this.campaignsService.pauseCampaign(this.campaignId);
  }
}
```

### 🛡️ **Guard Pattern**
```typescript
// Verificação de permissões
export function PermissionGuard({ 
  permission, 
  children, 
  fallback 
}: PermissionGuardProps) {
  const { hasPermission } = usePermissions();
  
  if (!hasPermission(permission)) {
    return fallback || null;
  }
  
  return <>{children}</>;
}
```

---

## 🔧 Configuração e Ambiente

### 🌍 **Variáveis de Ambiente**

```bash
# Supabase
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

# UAZ API
VITE_UAZAPI_BASE_URL=your_uazapi_url
VITE_UAZAPI_TOKEN=your_uazapi_token

# Configurações de campanha
VITE_MAX_CAMPAIGN_CONTACTS=10000
VITE_DEFAULT_DELAY_MIN=5
VITE_DEFAULT_DELAY_MAX=15
```

### ⚙️ **Configuração de Desenvolvimento**

```typescript
// config/campaigns.ts
export const CAMPAIGN_CONFIG = {
  maxContacts: parseInt(import.meta.env.VITE_MAX_CAMPAIGN_CONTACTS) || 10000,
  defaultDelayMin: parseInt(import.meta.env.VITE_DEFAULT_DELAY_MIN) || 5,
  defaultDelayMax: parseInt(import.meta.env.VITE_DEFAULT_DELAY_MAX) || 15,
  retryAttempts: 3,
  retryDelay: 1000,
  batchSize: 100
} as const;
```

---

## 🧪 Testes e Qualidade

### 🧪 **Estratégia de Testes**

#### **Testes Unitários**
```typescript
// __tests__/useCampaigns.test.ts
describe('useCampaigns', () => {
  it('should create campaign successfully', async () => {
    const { result } = renderHook(() => useCampaigns());
    
    await act(async () => {
      await result.current.createCampaign(mockCampaignData);
    });
    
    expect(result.current.campaigns).toHaveLength(1);
    expect(result.current.error).toBeNull();
  });
});
```

#### **Testes de Integração**
```typescript
// __tests__/CampaignForm.integration.test.tsx
describe('CampaignForm Integration', () => {
  it('should create campaign with filters', async () => {
    render(<CampaignForm {...mockProps} />);
    
    // Preencher formulário
    await user.type(screen.getByLabelText('Nome'), 'Test Campaign');
    await user.click(screen.getByText('Criar'));
    
    // Verificar se campanha foi criada
    expect(mockCreateCampaign).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Test Campaign',
        filters: expect.any(Array)
      })
    );
  });
});
```

### 📊 **Métricas de Qualidade**

- **Cobertura de Testes**: > 80%
- **Complexidade Ciclomática**: < 10
- **Duplicação de Código**: < 5%
- **Performance**: < 100ms para operações críticas

---

## 🚀 Deploy e Infraestrutura

### 🏗️ **Arquitetura de Deploy**

```mermaid
graph TB
    subgraph "Frontend"
        A[Vercel] --> B[React App]
        B --> C[Static Assets]
    end
    
    subgraph "Backend"
        D[Supabase] --> E[PostgreSQL]
        D --> F[Edge Functions]
        D --> G[Storage]
    end
    
    subgraph "External APIs"
        H[UAZ API]
        I[WhatsApp Business]
    end
    
    A --> D
    F --> H
    H --> I
```

### 🔄 **Pipeline de CI/CD**

```yaml
# .github/workflows/deploy.yml
name: Deploy Campaigns System

on:
  push:
    branches: [main]
    paths: ['src/components/campaigns/**', 'src/hooks/useCampaigns.ts']

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
      - run: npm ci
      - run: npm run test:campaigns
      - run: npm run lint:campaigns

  deploy:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npm run build
      - run: vercel deploy --prod
```

---

## 📈 Monitoramento e Observabilidade

### 📊 **Métricas de Sistema**

```typescript
// monitoring/campaigns-metrics.ts
export class CampaignMetrics {
  static trackCampaignCreated(campaignId: string, userId: string) {
    analytics.track('campaign_created', {
      campaign_id: campaignId,
      user_id: userId,
      timestamp: new Date().toISOString()
    });
  }
  
  static trackCampaignStarted(campaignId: string, contactCount: number) {
    analytics.track('campaign_started', {
      campaign_id: campaignId,
      contact_count: contactCount,
      timestamp: new Date().toISOString()
    });
  }
}
```

### 🔍 **Logs Estruturados**

```typescript
// utils/logger.ts
export class CampaignLogger {
  static info(message: string, context: any) {
    console.log(`[CAMPAIGNS] ${message}`, {
      timestamp: new Date().toISOString(),
      context,
      level: 'info'
    });
  }
  
  static error(message: string, error: Error, context: any) {
    console.error(`[CAMPAIGNS] ${message}`, {
      timestamp: new Date().toISOString(),
      error: error.message,
      stack: error.stack,
      context,
      level: 'error'
    });
  }
}
```

---

## 🔮 Roadmap Técnico

### 🎯 **Próximas Melhorias**

#### **Performance**
- Implementação de Virtual Scrolling para listas grandes
- Cache Redis para consultas frequentes
- Lazy loading de componentes pesados
- Otimização de re-renders

#### **Escalabilidade**
- Sistema de filas para processamento
- Sharding de campanhas por organização
- CDN para mídias
- Microserviços para processamento

#### **Observabilidade**
- Dashboard de métricas em tempo real
- Alertas automáticos para falhas
- Tracing distribuído
- Health checks automatizados

---

*Documentação técnica atualizada em: Janeiro 2025*
*Versão da arquitetura: 1.0.0*
