# Sistema de Criação de Leads Manual/Automático

## Visão Geral

Este documento descreve a funcionalidade de criação de leads (deals) manual/automática a partir de conversas no Inbox. O sistema permite que organizações escolham entre dois modos de operação:

- **Automático**: Leads são criados automaticamente quando uma conversa é iniciada
- **Manual**: Usuários devem criar leads manualmente através da interface

## Arquitetura

### 1. Banco de Dados

#### Tabela: `organizations_crmecoup`

Nova coluna adicionada:
```sql
lead_creation_mode TEXT DEFAULT 'automatic'
CHECK (lead_creation_mode IN ('automatic', 'manual'))
```

**Valores possíveis:**
- `automatic`: Criação automática de leads (padrão)
- `manual`: Criação manual de leads

#### Trigger: `auto_create_deal_from_conversation()`

O trigger foi modificado para verificar a configuração `lead_creation_mode` da organização antes de criar um deal automaticamente.

**Lógica:**
```sql
IF org_record.lead_creation_mode = 'manual' THEN
    -- Skip automatic deal creation
    RETURN NEW;
END IF;
```

### 2. Frontend

#### Hook: `useOrganization.ts`

Novo hook criado para gerenciar configurações de organização:

```typescript
const { organization, updateLeadCreationMode } = useOrganization();

// Atualizar modo
await updateLeadCreationMode('manual');
```

#### Hook: `useDeals.ts`

Novo método `createDealFromConversation()`:

```typescript
const { createDealFromConversation } = useDeals();

await createDealFromConversation(
  conversationId,
  contactId,
  dealData
);
```

**Funcionalidades:**
- Busca informações da conversa automaticamente
- Gera título padrão baseado no contato e canal
- Vincula deal à conversa via `conversation_id`

#### Componente: `LeadCreationSettings.tsx`

Interface para configurar o modo de criação de leads.

**Localização:** Settings > Pipelines e Regras

**Recursos:**
- Toggle entre Automático e Manual
- Explicação detalhada de cada modo
- Vantagens e desvantagens de cada opção
- Alert mostrando configuração atual

#### Componente: `CustomerProfile.tsx`

Modificações:

1. **Botão "Criar Lead"**
   - Aparece quando `profile.deals.length === 0` e `conversation` existe
   - Localizado no header da seção "Deals"
   - Também aparece no empty state da seção

2. **Dialog de Criação**
   - Abre `DealForm` com dados pré-preenchidos
   - `conversation_id` vinculado automaticamente
   - `contact_id` fixo (não pode ser alterado)
   - Título sugerido baseado no nome do contato e canal

3. **Indicadores Visuais**
   - "Nenhum lead encontrado" quando não há deals
   - Texto incentiva criação de lead a partir da conversa

## Fluxos de Uso

### Modo Automático (Padrão)

```mermaid
graph LR
A[Cliente envia mensagem] --> B[Conversa criada]
B --> C[Trigger avalia regras]
C --> D[Deal criado automaticamente]
D --> E[Deal aparece no CRM]
```

**Características:**
- ✅ Nenhum lead perdido
- ✅ Ideal para alto volume
- ⚠️ Pipeline pode ficar poluído

### Modo Manual

```mermaid
graph LR
A[Cliente envia mensagem] --> B[Conversa criada]
B --> C[Trigger verifica modo]
C --> D[Modo manual: skip]
D --> E[Agente abre CustomerProfile]
E --> F[Agente clica 'Criar Lead']
F --> G[Preenche dados do deal]
G --> H[Deal vinculado à conversa]
```

**Características:**
- ✅ Apenas leads qualificados
- ✅ Ideal para vendas consultivas
- ⚠️ Requer ação manual

## Migrations

### 1. `20251010000000_add_lead_creation_mode.sql`

- Adiciona coluna `lead_creation_mode` à tabela `organizations_crmecoup`
- Define valor padrão como `'automatic'`
- Adiciona constraint CHECK
- Cria índice para performance

### 2. `20251010000001_update_auto_deal_trigger.sql`

- Substitui função `auto_create_deal_from_conversation()`
- Adiciona verificação de `lead_creation_mode`
- Mantém compatibilidade com sistema de regras de pipeline
- Adiciona documentação no comentário da função

## Como Usar

### Para Administradores

1. Acesse **Settings > Pipelines e Regras**
2. Localize o card "Criação de Leads"
3. Selecione o modo desejado:
   - **Criação Automática**: Leads criados automaticamente
   - **Criação Manual**: Você controla quando criar leads
4. Clique em "Salvar Configuração"

### Para Agentes (Modo Manual)

1. Acesse uma conversa no **Inbox**
2. Clique no perfil do cliente (ícone de usuário)
3. Role até a seção "Deals"
4. Clique em **"Criar Lead"** ou **"Criar Lead a partir desta Conversa"**
5. Preencha os dados do deal:
   - Título (já sugerido)
   - Valor
   - Pipeline/Estágio
   - Intenção/Observações
6. Clique em **"Criar Deal"**

## Compatibilidade

### Sistema de Regras de Pipeline

O sistema de criação manual **não desabilita** as regras de pipeline. As regras continuam sendo avaliadas quando:

1. Modo automático está ativo
2. Um deal é criado manualmente (para determinar pipeline/estágio padrão)

### Conversas Existentes

A mudança de modo **não afeta** conversas ou deals já existentes. Apenas novas conversas são impactadas.

### Webhooks

Webhooks que criam conversas (WhatsApp, Instagram, Email) continuam funcionando normalmente. A decisão de criar ou não o deal é feita pelo trigger no banco de dados.

## Permissões

### Alterar Configuração

Apenas usuários com permissão `settings.organization` podem alterar o modo de criação de leads.

**Roles com acesso:**
- Owner
- Administrator

### Criar Lead Manualmente

Qualquer usuário com permissão `deals.create` pode criar leads manualmente.

**Roles com acesso:**
- Owner
- Administrator
- Agent

## Testes

### Teste do Modo Automático

1. Configure modo como "Automático"
2. Crie uma nova conversa via webhook ou interface
3. Verifique que o deal foi criado automaticamente no CRM
4. Confirme que as regras de pipeline foram aplicadas corretamente

### Teste do Modo Manual

1. Configure modo como "Manual"
2. Crie uma nova conversa
3. Verifique que **nenhum** deal foi criado automaticamente
4. Abra o CustomerProfile da conversa
5. Clique em "Criar Lead"
6. Preencha e salve o formulário
7. Verifique que o deal foi criado e vinculado à conversa

## Troubleshooting

### Problema: Deal não está sendo criado automaticamente

**Possíveis causas:**
1. Modo configurado como "Manual"
2. Nenhuma regra de pipeline corresponde
3. Pipeline padrão não está configurado

**Solução:**
1. Verifique Settings > Pipelines e Regras > Criação de Leads
2. Revise as regras de pipeline ativas
3. Confirme que existe um pipeline com `is_default = true`

### Problema: Botão "Criar Lead" não aparece

**Possíveis causas:**
1. Deal já existe para esta conversa
2. Variável `conversation` não foi passada ao componente
3. Usuário não tem permissão `deals.create`

**Solução:**
1. Verifique se já existe deal na seção "Deals"
2. Confirme que o componente está recebendo a prop `conversation`
3. Verifique permissões do usuário

### Problema: Erro ao salvar configuração

**Possíveis causas:**
1. Usuário não tem permissão `settings.organization`
2. Migration não foi aplicada
3. Valor inválido enviado

**Solução:**
1. Verifique role do usuário (Owner/Admin)
2. Execute migrations: `supabase db push`
3. Verifique console do navegador para erros

## Roadmap Futuro

Possíveis melhorias:

- [ ] Analytics: rastrear taxa de conversão de conversas para leads
- [ ] Notificações: alertar agentes quando conversas sem lead estão esperando
- [ ] Automação parcial: criar lead automaticamente apenas para certos canais
- [ ] Templates de lead: pré-configurar valores padrão por tipo de canal
- [ ] Qualificação automática: sugerir se uma conversa deve virar lead (ML)

## Referências

- [Pipeline Rules System](../supabase/migrations/20250917000000_pipeline_rules_system.sql)
- [Customer Profile Component](../src/components/inbox/CustomerProfile.tsx)
- [Deal Form Component](../src/components/crm/DealForm.tsx)
- [Use Deals Hook](../src/hooks/useDeals.ts)
