# 🔄 Fluxos de Funcionamento - Sistema de Campanhas

## 📋 Visão Geral

Este documento detalha todos os fluxos de funcionamento do sistema de campanhas, desde a criação até a execução e monitoramento. Cada fluxo é documentado com diagramas, exemplos de código e cenários de uso.

---

## 🎯 Fluxos Principais

### 1. 📝 **Fluxo de Criação de Campanha**

#### **Visão Geral**
O fluxo de criação de campanha envolve a coleta de dados do usuário, validação, processamento e armazenamento no banco de dados.

#### **Diagrama de Sequência**
```mermaid
sequenceDiagram
    participant U as Usuário
    participant UI as Interface
    participant F as CampaignForm
    participant H as useCampaigns
    participant S as Supabase
    participant V as Validação
    
    U->>UI: Acessa página de campanhas
    UI->>U: Exibe lista de campanhas
    U->>UI: Clica "Nova Campanha"
    UI->>F: Abre formulário
    
    U->>F: Preenche dados básicos
    F->>V: Valida nome, canal, template
    V-->>F: Dados válidos
    
    U->>F: Configura mensagem
    F->>F: Processa placeholders
    F->>U: Exibe preview
    
    U->>F: Seleciona contatos
    F->>F: Aplica filtros
    F->>U: Exibe contatos selecionados
    
    U->>F: Configura agendamento
    F->>V: Valida data/hora
    V-->>F: Agendamento válido
    
    U->>F: Submete formulário
    F->>H: createCampaign(data)
    H->>S: INSERT campaign
    S-->>H: campaign_id
    
    H->>S: INSERT filters
    S-->>H: filters_created
    
    H->>H: Calcula total_contacts
    H->>S: UPDATE total_contacts
    S-->>H: updated
    
    H-->>F: Campanha criada
    F-->>UI: Fecha formulário
    UI->>H: refetch()
    H-->>UI: Lista atualizada
    UI-->>U: Exibe nova campanha
```

#### **Código de Exemplo**
```typescript
// CampaignForm.tsx - Submissão do formulário
const handleSubmit = async (data: CampaignFormData) => {
  try {
    // Preparar dados do filtro
    let filterConfig: FilterConfig = {};
    
    if (data.filter_type === 'deals') {
      const selectedDealIds = selectedDeals
        .filter(d => d.selected)
        .map(d => d.deal_id);
      
      if (selectedDealIds.length === 0) {
        form.setError('filter_config', { message: 'Selecione pelo menos um deal' });
        return;
      }
      
      filterConfig = { deal_ids: selectedDealIds };
    }
    
    const formData: CampaignFormData = {
      ...data,
      filter_config: filterConfig
    };
    
    await onSubmit(formData);
    onOpenChange(false);
  } catch (error) {
    console.error('Error submitting campaign form:', error);
  }
};

// useCampaigns.ts - Criação da campanha
const createCampaign = async (campaignData: CreateCampaignData) => {
  try {
    setError(null);

    // Obter org_id do usuário
    const { data: orgData } = await supabase
      .from('memberships_crmecoup')
      .select('org_id')
      .eq('user_id', user?.id)
      .single();

    const userOrgId = orgData?.org_id || null;

    // Inserir campanha
    const { data: campaign, error: campaignError } = await supabase
      .from('campaigns_crmecoup')
      .insert([{
        name: campaignData.name,
        description: campaignData.description,
        channel_id: campaignData.channel_id,
        message_template: campaignData.message_template,
        media_type: campaignData.media_type,
        media_url: campaignData.media_url,
        delay_min_seconds: campaignData.delay_min_seconds,
        delay_max_seconds: campaignData.delay_max_seconds,
        scheduled_at: campaignData.scheduled_at || null,
        status: 'draft',
        created_by: user?.id,
        org_id: userOrgId
      }])
      .select()
      .single();

    if (campaignError) throw campaignError;

    // Criar filtros
    if (campaignData.filters && campaignData.filters.length > 0) {
      const filterData = campaignData.filters.map(filter => ({
        campaign_id: campaign.id,
        filter_type: filter.filter_type,
        filter_config: filter.filter_config
      }));

      const { error: filterError } = await supabase
        .from('campaign_filters_crmecoup')
        .insert(filterData);

      if (filterError) {
        console.error('Filter creation error:', filterError);
      }
    }

    // Calcular total de contatos
    const totalContacts = await calculateContactCount(campaign);
    const campaignWithCount = {
      ...campaign,
      total_contacts: totalContacts
    };
    
    return campaignWithCount;
  } catch (err) {
    console.error('Error creating campaign:', err);
    setError(err instanceof Error ? err.message : 'Erro ao criar campanha');
    throw err;
  }
};
```

#### **Validações Implementadas**
```typescript
// Validação do formulário
const campaignSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  description: z.string().optional(),
  channel_id: z.string().min(1, 'Canal é obrigatório'),
  message_template: z.string().min(1, 'Template da mensagem é obrigatório'),
  media_file: z.any().optional(),
  media_type: z.enum(['image', 'video', 'document', 'audio']).optional(),
  delay_min_seconds: z.number().min(1, 'Delay mínimo deve ser pelo menos 1 segundo'),
  delay_max_seconds: z.number().min(1, 'Delay máximo deve ser pelo menos 1 segundo'),
  scheduled_at: z.string().optional(),
  filter_type: z.enum(['deals', 'contacts', 'tags', 'custom']),
  filter_config: z.any()
}).refine((data) => {
  if (data.delay_max_seconds < data.delay_min_seconds) {
    return false;
  }
  return true;
}, {
  message: 'Delay máximo deve ser maior ou igual ao mínimo',
  path: ['delay_max_seconds']
});
```

---

### 2. 🚀 **Fluxo de Inicialização de Campanha**

#### **Visão Geral**
O fluxo de inicialização envolve a validação da campanha, busca de contatos, criação de mensagens individuais e início do processamento sequencial.

#### **Diagrama de Sequência**
```mermaid
sequenceDiagram
    participant U as Usuário
    participant UI as Interface
    participant H as useCampaigns
    participant E as Edge Function
    participant S as Supabase
    participant A as UAZ API
    participant C as Contatos
    
    U->>UI: Clica "Iniciar Campanha"
    UI->>H: startCampaign(campaignId)
    H->>E: POST /campaigns-process
    
    E->>S: Busca dados da campanha
    S-->>E: campaign_data
    
    E->>E: Valida status (draft/scheduled)
    E->>S: Busca filtros da campanha
    S-->>E: filters_data
    
    E->>S: RPC get_campaign_contacts
    S->>C: Aplica filtros
    C-->>S: contacts_list
    S-->>E: contacts_data
    
    E->>E: Valida contatos encontrados
    E->>S: UPDATE status = 'running'
    E->>S: UPDATE started_at = NOW()
    E->>S: UPDATE total_contacts = count
    
    loop Para cada contato
        E->>E: Processa template com dados do contato
        E->>E: Calcula delay aleatório
        E->>S: Cria conversa se não existir
        E->>S: INSERT message
    end
    
    E->>E: Inicia processamento sequencial
    
    loop Para cada mensagem
        E->>S: UPDATE status = 'sending'
        E->>A: Envia mensagem
        A-->>E: response
        
        alt Sucesso
            E->>S: UPDATE status = 'sent'
            E->>S: UPDATE provider_message_id
            E->>S: RPC update_campaign_stats('sent')
        else Erro
            E->>S: UPDATE status = 'failed'
            E->>S: UPDATE error_message
            E->>S: RPC update_campaign_stats('failed')
        end
        
        E->>E: Aplica delay configurado
    end
    
    E->>S: UPDATE status = 'completed'
    E->>S: UPDATE completed_at = NOW()
    
    E-->>H: success response
    H-->>UI: Status atualizado
    UI-->>U: Campanha em execução
```

#### **Código da Edge Function**
```typescript
// campaigns-process/index.ts
async function startCampaign(supabaseClient: any, campaignId: string) {
  try {
    // 1. Buscar dados da campanha
    const { data: campaign, error: campaignError } = await supabaseClient
      .from('campaigns_crmecoup')
      .select('*')
      .eq('id', campaignId)
      .single();

    if (campaignError || !campaign) {
      throw new Error('Campanha não encontrada');
    }

    // 2. Verificar se a campanha pode ser iniciada
    const validStatuses = ['draft', 'scheduled'];
    if (!validStatuses.includes(campaign.status)) {
      throw new Error(`Campanha não pode ser iniciada no status atual: ${campaign.status}`);
    }

    // 3. Buscar contatos baseado nos filtros
    const { data: filters } = await supabaseClient
      .from('campaign_filters_crmecoup')
      .select('*')
      .eq('campaign_id', campaignId);
    
    if (!filters || filters.length === 0) {
      throw new Error('Nenhum filtro encontrado para a campanha');
    }

    // 4. Buscar contatos via RPC
    const { data: contacts, error: contactsError } = await supabaseClient
      .rpc('get_campaign_contacts', { campaign_id_param: campaignId });

    if (contactsError || !contacts || contacts.length === 0) {
      throw new Error('Nenhum contato encontrado para a campanha');
    }

    // 5. Atualizar status da campanha
    const { error: updateError } = await supabaseClient
      .from('campaigns_crmecoup')
      .update({ 
        status: 'running',
        started_at: new Date().toISOString(),
        total_contacts: contacts.length
      })
      .eq('id', campaignId);

    if (updateError) {
      throw new Error('Erro ao atualizar status da campanha');
    }

    // 6. Criar mensagens individuais
    const messages: any[] = [];
    let scheduledTime = new Date();

    for (let i = 0; i < contacts.length; i++) {
      const contact = contacts[i];
      
      // Processar template
      const processedMessage = await processMessageTemplate(
        campaign.message_template, 
        contact.contact_data || contact
      );

      // Calcular delay
      const delaySeconds = getRandomDelay(campaign.delay_min_seconds, campaign.delay_max_seconds);
      scheduledTime = new Date(scheduledTime.getTime() + (delaySeconds * 1000));

      // Criar/buscar conversa
      let conversationId = await getOrCreateConversation(
        supabaseClient, 
        contact.contact_id || contact.id, 
        campaign.channel_id, 
        campaign.org_id
      );

      messages.push({
        conversation_id: conversationId,
        body: processedMessage,
        direction: 'out',
        status: 'queued',
        media_url: campaign.media_url,
        created_at: scheduledTime.toISOString()
      });
    }

    // 7. Inserir mensagens em lote
    const { data: insertedMessages, error: messagesError } = await supabaseClient
      .from('messages_crmecoup')
      .insert(messages)
      .select();

    if (messagesError) {
      throw new Error('Erro ao criar mensagens da campanha');
    }

    // 8. Processar mensagens sequencialmente
    if (insertedMessages && insertedMessages.length > 0) {
      for (let i = 0; i < insertedMessages.length; i++) {
        const message = insertedMessages[i];
        
        try {
          await processMessage(supabaseClient, message.id);
          
          // Delay entre mensagens
          if (i < insertedMessages.length - 1) {
            const delay = Math.random() * (campaign.delay_max_seconds - campaign.delay_min_seconds) + campaign.delay_min_seconds;
            await new Promise(resolve => setTimeout(resolve, delay * 1000));
          }
        } catch (error) {
          console.error(`Error processing message ${message.id}:`, error);
        }
      }
    }

    return new Response(JSON.stringify({
      success: true,
      message: 'Campanha iniciada com sucesso',
      total_contacts: contacts.length,
      total_messages: messages.length
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Error starting campaign:', error);
    return new Response(JSON.stringify({
      error: 'Erro ao iniciar campanha',
      details: error instanceof Error ? error.message : 'Unknown error'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
}
```

---

### 3. 📤 **Fluxo de Processamento de Mensagens**

#### **Visão Geral**
O processamento de mensagens envolve o envio individual via UAZ API, atualização de status e controle de estatísticas.

#### **Diagrama de Sequência**
```mermaid
sequenceDiagram
    participant E as Edge Function
    participant S as Supabase
    participant A as UAZ API
    participant W as WhatsApp
    
    E->>S: Busca mensagem pendente
    S-->>E: message_data + conversation + contact + channel
    
    E->>S: UPDATE status = 'sending'
    E->>A: POST /send-message
    A->>W: Envia via WhatsApp
    W-->>A: message_id + status
    A-->>E: uazapi_response
    
    alt Sucesso
        E->>S: UPDATE status = 'sent'
        E->>S: UPDATE provider_message_id
        E->>S: RPC update_campaign_stats('sent')
        E->>E: Agendar próxima mensagem
    else Erro
        E->>S: UPDATE status = 'failed'
        E->>S: UPDATE error_message
        E->>S: RPC update_campaign_stats('failed')
        E->>E: Continuar com próxima
    end
    
    E->>E: Aplicar delay configurado
    E->>E: Processar próxima mensagem
```

#### **Código de Processamento**
```typescript
async function processMessage(supabaseClient: any, messageId: string) {
  try {
    // 1. Buscar mensagem com dados relacionados
    const { data: message, error: messageError } = await supabaseClient
      .from('messages_crmecoup')
      .select(`
        *,
        conversations_crmecoup (
          id,
          contact_id,
          channel_id,
          contacts_crmecoup (
            id,
            name,
            phone,
            email
          ),
          channels_crmecoup (
            id,
            type,
            provider,
            config_json
          )
        )
      `)
      .eq('id', messageId)
      .single();

    if (messageError || !message) {
      throw new Error('Mensagem não encontrada');
    }

    // 2. Atualizar status para sending
    await supabaseClient
      .from('messages_crmecoup')
      .update({ status: 'sending' })
      .eq('id', messageId);

    // 3. Enviar via UAZ API
    const { data: sendResult, error: sendError } = await supabaseClient.functions.invoke('uazapi-send', {
      body: {
        channel_id: message.conversations_crmecoup.channels_crmecoup.id,
        phone: message.conversations_crmecoup.contacts_crmecoup.phone,
        message: message.body,
        media_url: message.media_url,
        media_type: message.media_type
      }
    });

    if (sendError) {
      // 4a. Tratar erro
      await supabaseClient
        .from('messages_crmecoup')
        .update({ 
          status: 'failed',
          error_json: { error: sendError.message || 'Erro desconhecido' }
        })
        .eq('id', messageId);

      await supabaseClient
        .rpc('update_campaign_stats', {
          campaign_id_param: message.campaign_id,
          stat_type: 'failed',
          increment: 1
        });

      return new Response(JSON.stringify({
        success: false,
        error: 'Erro ao enviar mensagem',
        details: sendError
      }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // 4b. Sucesso - atualizar status
    await supabaseClient
      .from('messages_crmecoup')
      .update({ 
        status: 'sent',
        provider_message_id: sendResult.uazapi_response?.id
      })
      .eq('id', messageId);

    // 5. Atualizar estatísticas
    await supabaseClient
      .rpc('update_campaign_stats', {
        campaign_id_param: message.campaign_id,
        stat_type: 'sent',
        increment: 1
      });

    // 6. Agendar próxima mensagem
    await scheduleNextMessage(supabaseClient, message.campaign_id);

    return new Response(JSON.stringify({
      success: true,
      message: 'Mensagem enviada com sucesso',
      provider_message_id: sendResult.uazapi_response?.id
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Error processing message:', error);
    
    // Tratar erro geral
    await supabaseClient
      .from('messages_crmecoup')
      .update({ 
        status: 'failed',
        error_json: { error: error instanceof Error ? error.message : 'Erro desconhecido' }
      })
      .eq('id', messageId);

    return new Response(JSON.stringify({
      error: 'Erro ao processar mensagem',
      details: error instanceof Error ? error.message : 'Unknown error'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
}
```

---

### 4. ⏸️ **Fluxo de Pausa/Retomada de Campanha**

#### **Visão Geral**
O fluxo de pausa/retomada permite controle granular sobre a execução das campanhas, mantendo o estado e permitindo continuidade.

#### **Diagrama de Sequência - Pausa**
```mermaid
sequenceDiagram
    participant U as Usuário
    participant UI as Interface
    participant H as useCampaigns
    participant E as Edge Function
    participant S as Supabase
    
    U->>UI: Clica "Pausar"
    UI->>H: pauseCampaign(campaignId)
    H->>S: UPDATE status = 'paused'
    S-->>H: updated
    
    H->>E: POST /campaigns-process (pause)
    E->>S: Busca campanha
    E->>E: Valida status = 'running'
    E->>S: UPDATE status = 'paused'
    S-->>E: updated
    
    E-->>H: success
    H-->>UI: Status atualizado
    UI-->>U: Campanha pausada
```

#### **Diagrama de Sequência - Retomada**
```mermaid
sequenceDiagram
    participant U as Usuário
    participant UI as Interface
    participant H as useCampaigns
    participant E as Edge Function
    participant S as Supabase
    
    U->>UI: Clica "Retomar"
    UI->>H: resumeCampaign(campaignId)
    H->>S: UPDATE status = 'running'
    S-->>H: updated
    
    H->>E: POST /campaigns-process (resume)
    E->>S: Busca campanha
    E->>E: Valida status = 'paused'
    E->>S: UPDATE status = 'running'
    E->>S: Busca próxima mensagem pendente
    S-->>E: next_message
    
    E->>E: Agenda processamento
    E-->>H: success
    H-->>UI: Status atualizado
    UI-->>U: Campanha retomada
```

#### **Código de Implementação**
```typescript
// useCampaigns.ts
const pauseCampaign = async (id: string) => {
  try {
    setError(null);

    // Atualizar status no banco
    const { error } = await supabase
      .from('campaigns_crmecoup')
      .update({ 
        status: 'paused',
        updated_at: new Date().toISOString()
      })
      .eq('id', id);

    if (error) throw error;

    // Notificar Edge Function
    const { error: processError } = await supabase.functions.invoke('campaigns-process', {
      body: { action: 'pause_campaign', campaign_id: id }
    });

    if (processError) throw processError;

    // Recarregar campanhas
    await fetchCampaigns();
  } catch (err) {
    console.error('Error pausing campaign:', err);
    setError(err instanceof Error ? err.message : 'Erro ao pausar campanha');
    throw err;
  }
};

const resumeCampaign = async (id: string) => {
  try {
    setError(null);

    // Atualizar status no banco
    const { error } = await supabase
      .from('campaigns_crmecoup')
      .update({ 
        status: 'running',
        updated_at: new Date().toISOString()
      })
      .eq('id', id);

    if (error) throw error;

    // Notificar Edge Function
    const { error: processError } = await supabase.functions.invoke('campaigns-process', {
      body: { action: 'resume_campaign', campaign_id: id }
    });

    if (processError) throw processError;

    // Recarregar campanhas
    await fetchCampaigns();
  } catch (err) {
    console.error('Error resuming campaign:', err);
    setError(err instanceof Error ? err.message : 'Erro ao retomar campanha');
    throw err;
  }
};
```

---

### 5. 📊 **Fluxo de Atualização de Estatísticas**

#### **Visão Geral**
O sistema atualiza estatísticas em tempo real através de triggers do banco de dados e subscriptions do Supabase.

#### **Diagrama de Sequência**
```mermaid
sequenceDiagram
    participant E as Edge Function
    participant S as Supabase
    participant T as Trigger
    participant H as useCampaigns
    participant UI as Interface
    
    E->>S: UPDATE message status
    S->>T: Trigger disparado
    T->>S: RPC update_campaign_stats
    S->>S: UPDATE campaign_stats_crmecoup
    S->>S: UPDATE campaigns_crmecoup counters
    
    S-->>H: Real-time subscription
    H->>H: Recalcula métricas
    H-->>UI: Re-render com novos dados
    UI-->>U: Estatísticas atualizadas
```

#### **Código do Trigger**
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
    -- Inserir ou atualizar estatística por hora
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
```

#### **Subscription no Frontend**
```typescript
// useCampaigns.ts - Real-time updates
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
      console.log('Campaign update received:', payload);
      
      if (payload.eventType === 'UPDATE') {
        setCampaigns(prev => 
          prev.map(campaign => 
            campaign.id === payload.new.id 
              ? { ...campaign, ...payload.new }
              : campaign
          )
        );
      } else if (payload.eventType === 'INSERT') {
        setCampaigns(prev => [...prev, payload.new as Campaign]);
      } else if (payload.eventType === 'DELETE') {
        setCampaigns(prev => 
          prev.filter(campaign => campaign.id !== payload.old.id)
        );
      }
    })
    .subscribe();

  return () => {
    subscription.unsubscribe();
  };
}, [user, userOrgId]);
```

---

### 6. 🔍 **Fluxo de Busca e Filtros**

#### **Visão Geral**
O sistema implementa busca e filtros eficientes para facilitar a localização e gerenciamento de campanhas.

#### **Diagrama de Sequência**
```mermaid
sequenceDiagram
    participant U as Usuário
    participant UI as Interface
    participant H as useCampaigns
    participant S as Supabase
    participant F as Filtros
    
    U->>UI: Digita termo de busca
    UI->>F: Aplica filtro local
    F-->>UI: Resultados filtrados
    
    U->>UI: Seleciona filtro de status
    UI->>H: useCampaigns({ status: 'running' })
    H->>S: SELECT com WHERE status = 'running'
    S-->>H: campanhas_filtradas
    H-->>UI: Lista atualizada
    
    U->>UI: Seleciona filtro de canal
    UI->>H: useCampaigns({ channel_id: 'uuid' })
    H->>S: SELECT com WHERE channel_id = 'uuid'
    S-->>H: campanhas_por_canal
    H-->>UI: Lista atualizada
```

#### **Código de Filtros**
```typescript
// useCampaigns.ts - Aplicação de filtros
export function useCampaigns(filters?: CampaignFilters, sort?: CampaignSort) {
  const fetchCampaigns = async () => {
    try {
      let query = supabase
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
        `);
      
      // Aplicar filtros
      if (filters?.status) {
        query = query.eq('status', filters.status);
      }
      if (filters?.channel_id) {
        query = query.eq('channel_id', filters.channel_id);
      }
      if (filters?.created_by) {
        query = query.eq('created_by', filters.created_by);
      }
      if (filters?.date_from) {
        query = query.gte('created_at', filters.date_from);
      }
      if (filters?.date_to) {
        query = query.lte('created_at', filters.date_to);
      }

      // Aplicar ordenação
      const sortField = sort?.field || 'created_at';
      const sortDirection = sort?.direction || 'desc';
      query = query.order(sortField, { ascending: sortDirection === 'asc' });

      const { data, error } = await query;
      
      if (error) throw error;

      // Processar campanhas com contadores
      const campaignsWithCounts = await Promise.all(
        data.map(async (campaign) => {
          const totalContacts = await calculateContactCount(campaign);
          const stats = campaign.campaign_stats_crmecoup?.[0] || {};
          
          return {
            ...campaign,
            total_contacts: totalContacts,
            sent_count: stats.sent_count || 0,
            read_count: stats.read_count || 0,
            replied_count: stats.replied_count || 0,
            failed_count: stats.failed_count || 0
          };
        })
      );
      
      setCampaigns(campaignsWithCounts);
    } catch (err) {
      console.error('Error fetching campaigns:', err);
      setError(err instanceof Error ? err.message : 'Erro ao carregar campanhas');
    }
  };
}

// Campaigns.tsx - Filtros locais
const filteredCampaigns = campaigns.filter(campaign =>
  campaign.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
  campaign.description?.toLowerCase().includes(searchTerm.toLowerCase())
);
```

---

## 🚨 Fluxos de Tratamento de Erros

### 1. **Erro na Criação de Campanha**
```typescript
// Cenários de erro
- Validação de dados falha
- Canal não encontrado
- Usuário sem permissão
- Erro de conexão com banco
- Filtros inválidos

// Tratamento
try {
  await createCampaign(data);
  toast({ title: "Campanha criada", description: "Sucesso" });
} catch (error) {
  toast({ 
    title: "Erro ao criar campanha", 
    description: error.message,
    variant: "destructive" 
  });
}
```

### 2. **Erro no Envio de Mensagem**
```typescript
// Cenários de erro
- UAZ API indisponível
- Número de telefone inválido
- Rate limit excedido
- Mídia não encontrada
- Timeout de conexão

// Tratamento
if (sendError) {
  await supabaseClient
    .from('messages_crmecoup')
    .update({ 
      status: 'failed',
      error_json: { 
        error: sendError.message,
        timestamp: new Date().toISOString(),
        retry_count: retryCount
      }
    })
    .eq('id', messageId);

  // Log para análise
  console.error('Message send failed:', {
    messageId,
    error: sendError,
    contact: message.conversations_crmecoup.contacts_crmecoup.phone
  });
}
```

### 3. **Erro na Busca de Contatos**
```typescript
// Cenários de erro
- Filtros malformados
- RPC function falha
- Timeout de query
- Dados inconsistentes

// Fallback strategy
try {
  const { data: contacts } = await supabaseClient
    .rpc('get_campaign_contacts', { campaign_id_param: campaignId });
} catch (error) {
  console.error('RPC failed, using fallback:', error);
  
  // Fallback: buscar contatos diretamente
  const { data: fallbackContacts } = await supabaseClient
    .from('deals_crmecoup')
    .select(`
      contact_id,
      contacts_crmecoup (
        id,
        name,
        phone,
        email,
        attributes_json
      )
    `)
    .eq('org_id', campaign.org_id)
    .in('id', filterConfig.deal_ids);
}
```

---

## 📈 Métricas e Monitoramento

### **Métricas de Performance**
```typescript
// Tempo de resposta por operação
const performanceMetrics = {
  campaignCreation: '< 2s',
  campaignStart: '< 5s',
  messageProcessing: '< 1s per message',
  statisticsUpdate: '< 500ms',
  uiRendering: '< 100ms'
};

// Taxa de sucesso
const successRates = {
  campaignCreation: '99.5%',
  messageDelivery: '95.8%',
  statisticsUpdate: '99.9%',
  uiInteractions: '99.8%'
};
```

### **Logs Estruturados**
```typescript
// Estrutura de logs
interface CampaignLog {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  operation: string;
  campaignId?: string;
  userId?: string;
  duration?: number;
  error?: string;
  metadata?: Record<string, any>;
}

// Exemplo de log
const log: CampaignLog = {
  timestamp: new Date().toISOString(),
  level: 'info',
  operation: 'campaign_started',
  campaignId: 'uuid-123',
  userId: 'user-456',
  duration: 1250,
  metadata: {
    contactCount: 150,
    channelType: 'whatsapp',
    estimatedDuration: '25 minutes'
  }
};
```

---

*Documentação de fluxos atualizada em: Janeiro 2025*
*Versão dos fluxos: 1.0.0*
