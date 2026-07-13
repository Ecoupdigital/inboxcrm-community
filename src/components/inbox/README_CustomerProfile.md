# 👤 Sistema de Perfil do Cliente

## 📋 Visão Geral

O sistema de perfil do cliente foi implementado para fornecer uma visão completa e centralizada de cada cliente diretamente do inbox de conversas. Esta funcionalidade permite gerenciar informações, deals e atividades do cliente de forma integrada.

## 🎯 Funcionalidades Implementadas

### 1. **Acesso ao Perfil**
- **Botão dedicado**: Ícone de contato no header do chat
- **Nome clicável**: Clique no nome do cliente no header
- **Menu dropdown**: Opção "Ver Perfil do Cliente" no menu de ações

### 2. **Abas do Perfil**

#### **Aba Informações**
- ✅ Visualização completa dos dados do contato
- ✅ Edição inline das informações (nome, email, telefone, empresa)
- ✅ Histórico de conversas por canal
- ✅ Tags e metadados customizados
- ✅ Data de cadastro e última atividade

#### **Aba Deals**
- ✅ Lista de todos os deals do cliente
- ✅ Informações detalhadas (valor, estágio, pipeline, responsável)
- ✅ Edição de deals existentes
- ✅ Movimentação entre pipelines/estágios
- ✅ Sistema de atribuição a usuários
- ✅ Visualização de intenções e notas

#### **Aba Atividades**
- ✅ Histórico cronológico de atividades
- ✅ Atividades automáticas (criação de deals, conversas)
- ✅ Timeline visual com timestamps

### 3. **Funcionalidades de Gestão**

#### **Edição de Contato**
```typescript
// Formulário integrado com validação Zod
const updateContact = async (contactData) => {
  await updateContact(contactData);
  // Atualização automática do perfil
};
```

#### **Controle de Deals**
```typescript
// Movimentação entre pipelines
const moveDealToPipeline = async (dealId, pipelineId, stageId) => {
  await moveDealToPipeline(dealId, pipelineId, stageId);
};

// Atribuição de responsáveis
const handleAssignDeal = async (dealId, assigneeId) => {
  await updateDeal(dealId, { assignee_id: assigneeId });
};
```

#### **Sistema de Membros**
- Integração com `memberships_crmecoup`
- Lista de usuários disponíveis para atribuição
- Controle de permissões por role

## 🔧 Componentes Criados

### **1. `CustomerProfile.tsx`**
- Componente principal do perfil
- Interface com abas (Tabs)
- Integração com formulários de edição
- Gerenciamento de estado local

### **2. `useCustomerProfile.ts`**
- Hook personalizado para dados do cliente
- Consolidação de informações (contato, deals, conversas)
- Funções de atualização e movimentação
- Geração automática de atividades

### **3. `useMembers.ts`**
- Hook para buscar membros da organização
- Integração com sistema de profiles
- Suporte a roles e permissões

## 📊 Estrutura de Dados

### **CustomerProfile Interface**
```typescript
interface CustomerProfile {
  contact: Contact;
  deals: (Deal & {
    stages_crmecoup?: { name: string; position: number };
    pipelines_crmecoup?: { name: string };
  })[];
  conversations: {
    id: string;
    status: string;
    channel_type: string;
    created_at: string;
    last_message_at: string;
  }[];
  activities: CustomerActivity[];
}
```

### **CustomerActivity Interface**
```typescript
interface CustomerActivity {
  id: string;
  type: 'message_sent' | 'message_received' | 'deal_created' | 'deal_updated' | 'conversation_assigned' | 'conversation_closed';
  description: string;
  created_at: string;
  metadata?: Record<string, any>;
}
```

## 🎨 Interface do Usuário

### **Design Responsivo**
- Modal com largura adaptável (`max-w-4xl`)
- Altura controlada com scroll (`max-h-[90vh]`)
- Layout em abas para organização

### **Elementos Visuais**
- Avatar do cliente com iniciais
- Badges para status e tags
- Ícones contextuais (Lucide React)
- Cores semânticas para status

### **Interações**
- Clique no nome para abrir perfil
- Botões de ação rápida
- Dropdowns para seleção
- Formulários modais para edição

## 🔄 Fluxo de Dados

### **1. Abertura do Perfil**
```mermaid
graph TD
    A[Usuário clica no perfil] --> B[useCustomerProfile hook]
    B --> C[Busca dados do contato]
    B --> D[Busca deals relacionados]
    B --> E[Busca conversas]
    B --> F[Gera atividades]
    C --> G[Renderiza perfil completo]
    D --> G
    E --> G
    F --> G
```

### **2. Edição de Dados**
```mermaid
graph TD
    A[Usuário edita informação] --> B[Validação Zod]
    B --> C[Atualização no Supabase]
    C --> D[Atualização do estado local]
    D --> E[Feedback visual (toast)]
```

## 🚀 Benefícios

### **Para Agentes**
- Visão completa do cliente em um só lugar
- Edição rápida de informações
- Controle total sobre deals
- Histórico de atividades centralizado

### **Para Gestores**
- Controle de atribuições
- Visibilidade de pipeline
- Histórico de atividades
- Métricas consolidadas

### **Para o Sistema**
- Integração nativa com inbox
- Reutilização de componentes existentes
- Consistência com design system
- Performance otimizada

## 📈 Próximas Melhorias

### **Funcionalidades Planejadas**
1. **Notas e Comentários**: Sistema de anotações sobre o cliente
2. **Histórico de Mensagens**: Busca e filtro de mensagens
3. **Métricas do Cliente**: Tempo de resposta, satisfação, etc.
4. **Integração com Tags**: Sistema de tags mais robusto
5. **Exportação de Dados**: PDF/Excel com dados do cliente

### **Melhorias Técnicas**
1. **Cache Inteligente**: Otimização de performance
2. **Real-time Updates**: Sincronização automática
3. **Offline Support**: Funcionamento sem internet
4. **Testes Automatizados**: Cobertura completa
5. **Documentação API**: Swagger/OpenAPI

---

*Implementado em: 17 de setembro de 2025*  
*Versão: 1.0.0*  
*Baseado na arquitetura modular do InboxCRM*
