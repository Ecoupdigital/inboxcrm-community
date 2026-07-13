# 📢 Sistema de Campanhas de Marketing - InboxCRM Deal Flow

## 📋 Visão Geral

O Sistema de Campanhas é um módulo completo de marketing digital que permite criar, gerenciar e executar campanhas de envio em massa através de múltiplos canais de comunicação. O sistema integra-se diretamente com o pipeline CRM, permitindo segmentação inteligente de contatos baseada em deals, estágios e outros critérios.

---

## 🎯 Funcionalidades Principais

### ✨ Criação e Configuração
- **Templates de Mensagem**: Sistema de placeholders para personalização dinâmica
- **Seleção de Canais**: Integração com WhatsApp, Email, Instagram e outros canais
- **Agendamento**: Envio imediato ou agendado para data/hora específica
- **Mídia Anexa**: Suporte a imagens, vídeos, documentos e áudios
- **Delay Configurável**: Intervalos aleatórios entre envios para evitar spam

### 🎯 Segmentação Inteligente
- **Filtro por Deals**: Seleção baseada em negócios específicos do pipeline
- **Filtro por Pipeline/Estágio**: Segmentação por estágios do funil de vendas
- **Filtro por Contatos**: Seleção manual de contatos específicos
- **Filtros Customizados**: SQL personalizado para critérios avançados

### 📊 Monitoramento e Analytics
- **Estatísticas em Tempo Real**: Acompanhamento de envios, entregas e respostas
- **Taxas de Conversão**: Cálculo automático de taxas de entrega, leitura e resposta
- **Relatórios Detalhados**: Métricas por período e campanha
- **Status de Mensagens**: Rastreamento individual de cada envio

### 🔄 Controle de Execução
- **Pausar/Retomar**: Controle total sobre execução das campanhas
- **Cancelamento**: Interrupção segura com preservação de dados
- **Reprocessamento**: Reenvio de mensagens falhadas
- **Logs Detalhados**: Rastreamento completo de erros e sucessos

---

## 🏗️ Arquitetura do Sistema

### 📁 Estrutura de Arquivos

```
src/
├── components/campaigns/
│   ├── CampaignCard.tsx          # Card de exibição da campanha
│   ├── CampaignForm.tsx          # Formulário de criação/edição
│   └── UazApiConfigGuide.tsx     # Guia de configuração UAZ API
├── hooks/
│   └── useCampaigns.ts           # Hook principal de gerenciamento
├── pages/app/
│   └── Campaigns.tsx             # Página principal de campanhas
├── types/
│   └── campaigns.ts              # Definições de tipos TypeScript
└── services/
    └── uazApiService.ts          # Integração com UAZ API

supabase/
├── functions/campaigns-process/
│   └── index.ts                  # Edge Function de processamento
└── migrations/
    ├── 20250120000000_campaigns_system.sql
    ├── 20250120000001_add_campaigns_permissions.sql
    ├── 20250120000002_fix_campaigns_rls.sql
    ├── 20250120000003_allow_null_org_id.sql
    └── 20250120000004_fix_conversations_rls.sql
```

### 🔄 Fluxo de Dados

```mermaid
graph TB
    A[Usuário cria campanha] --> B[CampaignForm valida dados]
    B --> C[useCampaigns.createCampaign]
    C --> D[Supabase insere campanha]
    D --> E[Cria filtros de contatos]
    E --> F[Usuário inicia campanha]
    F --> G[Edge Function campaigns-process]
    G --> H[Busca contatos via filtros]
    H --> I[Cria mensagens individuais]
    I --> J[Processa com delay configurado]
    J --> K[Envia via UAZ API]
    K --> L[Atualiza estatísticas]
    L --> M[Atualiza status da campanha]
```

---

## 🗄️ Modelo de Dados

### 📊 Tabelas Principais

#### 1. **campaigns_crmecoup** - Campanhas
```sql
- id: UUID (PK)
- org_id: UUID (FK → organizations_crmecoup)
- name: TEXT (nome da campanha)
- description: TEXT (descrição opcional)
- status: TEXT (draft, scheduled, running, paused, completed, cancelled)
- channel_id: UUID (FK → channels_crmecoup)
- message_template: TEXT (template com placeholders)
- media_url: TEXT (URL da mídia anexa)
- media_type: TEXT (image, video, document, audio)
- delay_min_seconds: INTEGER (delay mínimo entre envios)
- delay_max_seconds: INTEGER (delay máximo entre envios)
- scheduled_at: TIMESTAMPTZ (data/hora agendada)
- started_at: TIMESTAMPTZ (quando foi iniciada)
- completed_at: TIMESTAMPTZ (quando foi concluída)
- total_contacts: INTEGER (total de contatos)
- sent_count: INTEGER (mensagens enviadas)
- failed_count: INTEGER (mensagens falhadas)
- delivered_count: INTEGER (mensagens entregues)
- read_count: INTEGER (mensagens lidas)
- replied_count: INTEGER (mensagens respondidas)
- created_by: UUID (FK → auth.users)
- created_at: TIMESTAMPTZ
- updated_at: TIMESTAMPTZ
```

#### 2. **campaign_messages_crmecoup** - Mensagens Individuais
```sql
- id: UUID (PK)
- campaign_id: UUID (FK → campaigns_crmecoup)
- contact_id: UUID (FK → contacts_crmecoup)
- message_body: TEXT (mensagem processada)
- media_url: TEXT (URL da mídia)
- media_type: TEXT (tipo da mídia)
- status: TEXT (pending, sending, sent, delivered, read, failed, cancelled)
- scheduled_at: TIMESTAMPTZ (quando deve ser enviada)
- sent_at: TIMESTAMPTZ (quando foi enviada)
- provider_message_id: TEXT (ID no provedor UAZ)
- error_message: TEXT (erro se falhou)
- conversation_id: UUID (FK → conversations_crmecoup)
- created_at: TIMESTAMPTZ
```

#### 3. **campaign_filters_crmecoup** - Filtros de Segmentação
```sql
- id: UUID (PK)
- campaign_id: UUID (FK → campaigns_crmecoup)
- filter_type: TEXT (deals, contacts, tags, custom)
- filter_config: JSONB (configuração do filtro)
- created_at: TIMESTAMPTZ
```

#### 4. **campaign_stats_crmecoup** - Estatísticas Detalhadas
```sql
- id: UUID (PK)
- campaign_id: UUID (FK → campaigns_crmecoup)
- date: DATE (data da estatística)
- hour: INTEGER (hora 0-23, NULL para diário)
- sent_count: INTEGER
- delivered_count: INTEGER
- read_count: INTEGER
- replied_count: INTEGER
- failed_count: INTEGER
- created_at: TIMESTAMPTZ
```

### 🔗 Relacionamentos

```mermaid
erDiagram
    CAMPAIGNS ||--o{ CAMPAIGN_MESSAGES : "has messages"
    CAMPAIGNS ||--o{ CAMPAIGN_FILTERS : "has filters"
    CAMPAIGNS ||--o{ CAMPAIGN_STATS : "has stats"
    CAMPAIGNS }o--|| ORGANIZATIONS : "belongs to"
    CAMPAIGNS }o--|| CHANNELS : "uses channel"
    CAMPAIGNS }o--|| USERS : "created by"
    CAMPAIGN_MESSAGES }o--|| CONTACTS : "sent to"
    CAMPAIGN_MESSAGES }o--|| CONVERSATIONS : "creates conversation"
```

---

## 🚀 Fluxo de Funcionamento

### 1. **Criação da Campanha**

1. **Usuário acessa** a página de campanhas
2. **Clica em "Nova Campanha"** (verificação de permissão)
3. **Preenche formulário** com:
   - Nome e descrição
   - Canal de comunicação
   - Template da mensagem com placeholders
   - Mídia opcional
   - Delay entre envios
   - Agendamento (opcional)
4. **Seleciona contatos** via filtros:
   - Por deals específicos
   - Por pipeline/estágio
   - Por contatos individuais
5. **Sistema valida** dados e cria campanha com status `draft`

### 2. **Inicialização da Campanha**

1. **Usuário clica "Iniciar"** na campanha
2. **Sistema chama** Edge Function `campaigns-process`
3. **Function busca contatos** baseado nos filtros configurados
4. **Processa template** substituindo placeholders por dados reais
5. **Cria mensagens individuais** para cada contato
6. **Calcula delays** aleatórios entre envios
7. **Atualiza status** para `running`
8. **Inicia processamento** sequencial das mensagens

### 3. **Processamento das Mensagens**

1. **Para cada mensagem**:
   - Atualiza status para `sending`
   - Chama UAZ API para envio
   - Atualiza status baseado no resultado
   - Atualiza estatísticas da campanha
   - Aplica delay configurado
2. **Em caso de erro**:
   - Marca mensagem como `failed`
   - Registra erro detalhado
   - Continua com próxima mensagem
3. **Ao final**:
   - Atualiza status da campanha para `completed`
   - Registra timestamp de conclusão

### 4. **Monitoramento em Tempo Real**

1. **Interface atualiza** estatísticas automaticamente
2. **Usuário pode**:
   - Pausar campanha em execução
   - Retomar campanha pausada
   - Cancelar campanha
   - Visualizar estatísticas detalhadas
3. **Sistema registra** todos os eventos para auditoria

---

## 🎨 Interface do Usuário

### 📱 Página Principal de Campanhas

#### **Métricas Gerais**
- Total de campanhas
- Mensagens enviadas
- Taxa de resposta
- Campanhas concluídas

#### **Filtros e Busca**
- Busca por nome/descrição
- Filtro por status
- Filtro por canal
- Ordenação por data/status

#### **Lista de Campanhas**
- Cards responsivos com informações essenciais
- Status visual com cores e ícones
- Ações contextuais (editar, pausar, cancelar, etc.)
- Progresso em tempo real para campanhas ativas

### 📝 Formulário de Campanha

#### **Aba Básico**
- Nome e descrição
- Seleção de canal
- Configuração de delays

#### **Aba Mensagem**
- Editor de template com placeholders
- Preview em tempo real
- Upload de mídia
- Validação de formato

#### **Aba Contatos**
- Seleção de filtros
- Lista de deals disponíveis
- Preview dos contatos selecionados
- Validação de seleção

#### **Aba Agendamento**
- Seletor de data/hora
- Opção de envio imediato
- Validação de horário

---

## 🔧 APIs e Integrações

### 🌐 Edge Functions

#### **campaigns-process**
```typescript
// Ações suportadas
- start_campaign: Inicia uma campanha
- pause_campaign: Pausa campanha em execução
- resume_campaign: Retoma campanha pausada
- cancel_campaign: Cancela campanha
- process_message: Processa mensagem individual
```

#### **uazapi-send**
```typescript
// Integração com UAZ API
- Envio de mensagens via WhatsApp
- Suporte a mídia
- Tratamento de erros
- Retry automático
```

### 🔌 Hooks Customizados

#### **useCampaigns**
```typescript
interface UseCampaignsReturn {
  campaigns: Campaign[];
  loading: boolean;
  error: string | null;
  createCampaign: (data: CreateCampaignData) => Promise<Campaign>;
  updateCampaign: (id: string, data: UpdateCampaignData) => Promise<void>;
  deleteCampaign: (id: string) => Promise<void>;
  startCampaign: (id: string) => Promise<void>;
  pauseCampaign: (id: string) => Promise<void>;
  resumeCampaign: (id: string) => Promise<void>;
  cancelCampaign: (id: string) => Promise<void>;
  fetchMessages: (campaignId: string) => Promise<CampaignMessage[]>;
  fetchStats: (campaignId: string) => Promise<CampaignStats>;
  refetch: () => Promise<void>;
}
```

---

## 🔒 Segurança e Permissões

### 🛡️ Row Level Security (RLS)

Todas as tabelas implementam RLS baseado em `org_id`:

```sql
-- Exemplo de política RLS
CREATE POLICY "Users can access org campaigns" ON campaigns_crmecoup
FOR ALL USING (public.user_has_org_access_crmecoup(auth.uid(), org_id));
```

### 🔐 Permissões de Usuário

```typescript
// Permissões específicas do sistema de campanhas
- campaigns.view: Visualizar campanhas
- campaigns.create: Criar campanhas
- campaigns.edit: Editar campanhas
- campaigns.delete: Excluir campanhas
- campaigns.send: Iniciar campanhas
- campaigns.pause: Pausar campanhas
- campaigns.resume: Retomar campanhas
- campaigns.stats: Visualizar estatísticas
```

### 🔍 Auditoria

- Logs detalhados de todas as operações
- Rastreamento de mudanças de status
- Histórico de erros e tentativas
- Timestamps de todas as ações

---

## 📈 Performance e Escalabilidade

### ⚡ Otimizações Implementadas

#### **Banco de Dados**
- Índices otimizados para consultas frequentes
- Particionamento por organização
- Queries eficientes com JOINs otimizados
- Uso de JSONB para configurações flexíveis

#### **Processamento**
- Processamento assíncrono de mensagens
- Delays configuráveis para evitar rate limiting
- Retry automático em caso de falhas
- Batching de operações de banco

#### **Interface**
- Lazy loading de componentes
- Debounce em filtros de busca
- Cache de dados frequentemente acessados
- Atualizações incrementais

### 📊 Métricas de Performance

- **Tempo de criação**: < 2s para campanhas simples
- **Processamento**: ~100 mensagens/minuto
- **Interface**: < 1s para carregamento inicial
- **Escalabilidade**: Suporte a 10k+ contatos por campanha

---

## 🐛 Troubleshooting

### ❌ Problemas Comuns

#### **Campanha não inicia**
- Verificar se há contatos selecionados
- Validar configuração do canal
- Verificar permissões do usuário
- Analisar logs da Edge Function

#### **Mensagens não são enviadas**
- Verificar configuração UAZ API
- Validar formato do telefone
- Verificar rate limits do provedor
- Analisar logs de erro

#### **Estatísticas não atualizam**
- Verificar triggers do banco
- Validar RLS policies
- Verificar permissões de escrita
- Analisar logs de atualização

### 🔍 Logs e Debug

#### **Frontend**
```typescript
// Habilitar logs detalhados
console.log('🔍 [DEBUG] Campaign data:', campaign);
```

#### **Backend**
```typescript
// Logs da Edge Function
console.log('🚀 [DEBUG] Starting campaign:', campaignId);
```

#### **Banco de Dados**
```sql
-- Verificar campanhas com problemas
SELECT * FROM campaigns_crmecoup 
WHERE status = 'running' 
AND started_at < NOW() - INTERVAL '1 hour';
```

---

## 🚀 Próximos Passos

### 🔮 Funcionalidades Futuras

#### **Segmentação Avançada**
- Filtros por tags personalizadas
- Segmentação comportamental
- A/B testing de campanhas
- Segmentação por histórico de interação

#### **Automação Inteligente**
- Campanhas baseadas em eventos
- Sequências de follow-up automáticas
- Integração com webhooks
- Machine learning para otimização

#### **Analytics Avançados**
- Heatmaps de engajamento
- Análise de sentimentos
- Relatórios personalizados
- Exportação de dados

#### **Integrações Adicionais**
- Mais provedores de mensagens
- Integração com CRM externos
- APIs de terceiros
- Webhooks bidirecionais

### 📋 Melhorias Técnicas

- Implementação de cache Redis
- Otimização de queries complexas
- Sistema de filas para processamento
- Monitoramento em tempo real
- Backup automático de campanhas

---

## 📚 Referências

### 🔗 Documentação Relacionada
- [Arquitetura do Sistema](./ARQUITETURA_SISTEMA.md)
- [Esquema do Banco de Dados](./BANCO_DADOS_ESQUEMA.md)
- [Sistema de Permissões](./CHANGELOG_PERMISSIONS.md)
- [Integrações UAZ API](./DEBUG_UAZAPI.md)

### 🛠️ Tecnologias Utilizadas
- **Frontend**: React, TypeScript, Tailwind CSS
- **Backend**: Supabase, PostgreSQL, Edge Functions
- **Integrações**: UAZ API, WhatsApp Business
- **Deploy**: Vercel, Supabase Cloud

---

*Documentação atualizada em: Janeiro 2025*
*Versão do sistema: 1.0.0*
