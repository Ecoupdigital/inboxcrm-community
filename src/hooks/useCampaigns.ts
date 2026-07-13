/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import type { 
  Campaign, 
  CampaignMessage, 
  CampaignStats, 
  CreateCampaignData, 
  UpdateCampaignData,
  FilterConfig
} from '@/types/campaigns';

// F63 CAMP-05: datetime-local e horario LOCAL; gravar ISO UTC e derivar status.
const toScheduleFields = (scheduledAt?: string | null) => {
  if (!scheduledAt) return { scheduled_at: null, status: 'draft' as const };
  const d = new Date(scheduledAt); // parse local
  return {
    scheduled_at: d.toISOString(),
    status: d.getTime() > Date.now() ? ('scheduled' as const) : ('draft' as const),
  };
};

export interface CampaignFilters {
  status?: string;
  channel_id?: string;
  created_by?: string;
  date_from?: string;
  date_to?: string;
}

export interface CampaignSort {
  field: 'name' | 'created_at' | 'scheduled_at' | 'status';
  direction: 'asc' | 'desc';
}

export function useCampaigns(filters?: CampaignFilters, sort?: CampaignSort) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [, setIsFetching] = useState(false);
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const isFetchingRef = useRef(false);

  // Função para buscar ou criar contatos baseado em números de telefone
  const getOrCreateContactsByPhone = async (phones: string[], orgId: string): Promise<string[]> => {
    const contactIds: string[] = [];

    // Buscar contatos existentes
    const { data: existingContacts, error: fetchError} = await supabase
      .from('contacts_crmecoup')
      .select('id, phone')
      .eq('org_id', orgId)
      .in('phone', phones);

    if (fetchError) {
      throw fetchError;
    }

    // Mapear telefones existentes para IDs
    const existingPhoneMap = new Map<string, string>();
    (existingContacts || []).forEach(contact => {
      existingPhoneMap.set(contact.phone ?? "", contact.id);
      contactIds.push(contact.id);
    });

    // Identificar números que precisam ser criados
    const phonesToCreate = phones.filter(phone => !existingPhoneMap.has(phone));

    if (phonesToCreate.length > 0) {
      // Criar novos contatos em lote
      const newContacts = phonesToCreate.map(phone => ({
        org_id: orgId,
        name: phone, // Usar o número como nome
        phone: phone,
        email: null
      }));

      const { data: createdContacts, error: createError } = await supabase
        .from('contacts_crmecoup')
        .insert(newContacts)
        .select('id, phone');

      if (createError) {
        throw createError;
      }

      // Adicionar IDs dos novos contatos
      (createdContacts || []).forEach(contact => {
        contactIds.push(contact.id);
      });
    }

    return contactIds;
  };

  // Função para calcular total de contatos baseado nos filtros
  const calculateContactCount = async (
    campaign: Campaign,
    prefetchedFilter?: { filter_type?: string | null; filter_config?: unknown } | null
  ): Promise<number> => {
    try {
      // BUG-01/PERF-02 (auditoria fatia2): o filtro pode vir pré-carregado (batch em
      // fetchCampaigns) para evitar N+1 de campaign_filters. Sem prefetch (undefined,
      // ex: refresh de campanha única em L359), busca aqui — comportamento idêntico.
      let filter = prefetchedFilter;
      if (filter === undefined) {
        const { data: filters } = await supabase
          .from('campaign_filters_crmecoup')
          .select('*')
          .eq('campaign_id', campaign.id);

        if (!filters || filters.length === 0) {
          return 0;
        }
        filter = filters[0];
      }

      if (!filter) {
        return 0;
      }
      const fc = (filter.filter_config || {}) as FilterConfig;

      if (filter.filter_type === 'custom' && fc) {
        // Para filtro customizado, contar números de telefone ou contact_ids (compatibilidade)

        // Verificar se usa custom_phones (novo formato)
        if (fc.custom_phones && Array.isArray(fc.custom_phones) && fc.custom_phones.length > 0) {
          return fc.custom_phones.length;
        }

        // Fallback para contact_ids (formato antigo - compatibilidade)
        if (fc.contact_ids && Array.isArray(fc.contact_ids) && fc.contact_ids.length > 0) {
          return fc.contact_ids.length;
        }

        return 0;
      } else if (filter.filter_type === 'deals' && fc) {
        // Verificar se org_id é válido
        if (!campaign.org_id) {
          return 0;
        }

        // PRIORIDADE: Filtro por estágios (novo comportamento)
        if (fc.stage_ids && fc.stage_ids.length > 0) {
          
          const { count, error } = await supabase
            .from('deals_crmecoup')
            .select('contact_id', { count: 'exact', head: true })
            .eq('org_id', campaign.org_id)
            .eq('pipeline_id', fc.pipeline_id ?? '')
            .in('stage_id', fc.stage_ids);

          if (error) {
            return 0;
          }
          
          return count || 0;
        }

        // FALLBACK: Filtro por deal_ids específicos (compatibilidade com campanhas antigas)
        if (fc.deal_ids && fc.deal_ids.length > 0) {
          const { count, error } = await supabase
            .from('deals_crmecoup')
            .select('contact_id', { count: 'exact', head: true })
            .in('id', fc.deal_ids)
            .eq('org_id', campaign.org_id);

          if (error) {
            return 0;
          }
          
          return count || 0;
        }

        return 0;
      }

      return 0;
    } catch (error) {
      return 0;
    }
  };

  const fetchCampaigns = async () => {
    // Evitar múltiplas execuções simultâneas
    if (isFetchingRef.current) {
      return;
    }

    try {
      isFetchingRef.current = true;
      setIsFetching(true);
      setLoading(true);
      setError(null);

      // Usar query direta sem tipos específicos para evitar erros de tipo
      let query = supabase
        .from('campaigns_crmecoup' as any)
        .select(`
          *,
          channels_crmecoup (
            id,
            type,
            provider,
            is_active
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

      const { data, error: fetchError } = await query;

      if (fetchError) {
        throw fetchError;
      }
      
      // BUG-01/PERF-02 (auditoria fatia2): busca TODOS os campaign_filters numa
      // query só (evita N+1 — antes era 1 query por campanha dentro do .map).
      const validCampaigns = (data as unknown as Campaign[]).filter(campaign => campaign.org_id);
      const filtersByCampaign = new Map<string, { filter_type?: string | null; filter_config?: unknown }>();
      if (validCampaigns.length > 0) {
        const { data: allFilters } = await supabase
          .from('campaign_filters_crmecoup')
          .select('*')
          .in('campaign_id', validCampaigns.map(c => c.id));
        for (const f of (allFilters || []) as Array<{ campaign_id: string; filter_type?: string | null; filter_config?: unknown }>) {
          // primeiro filtro por campanha (espelha o antigo filters[0])
          if (!filtersByCampaign.has(f.campaign_id)) filtersByCampaign.set(f.campaign_id, f);
        }
      }

      // Calcular total de contatos para cada campanha (apenas com org_id válido)
      const campaignsWithCounts = await Promise.all(
        validCampaigns
          .map(async (campaign) => {
            const totalContacts = await calculateContactCount(campaign, filtersByCampaign.get(campaign.id) ?? null);
            
            // Processar estatísticas da campanha - usar dados diretos da tabela campaigns
            const sentCount = campaign.sent_count || 0;
            const readCount = campaign.read_count || 0;
            const repliedCount = campaign.replied_count || 0;
            const failedCount = campaign.failed_count || 0;
            
            
            return {
              ...campaign,
              total_contacts: totalContacts,
              sent_count: sentCount,
              read_count: readCount,
              replied_count: repliedCount,
              failed_count: failedCount
            };
          })
      );

      setCampaigns(campaignsWithCounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar campanhas');
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
      setIsFetching(false);
    }
  };

  // Recarrega ao trocar de usuário OU de organização. BUG-04 (auditoria 2026-06-14
  // fatia2): com deps só [user] + guard hasFetched, trocar de org via
  // switchOrganization NÃO refazia o fetch — a lista continuava mostrando campanhas
  // da org anterior (vazamento multi-tenant). O removeQueries do switch só limpa o
  // cache do React Query; este hook usa estado manual (useState), então precisa
  // reagir ao currentOrganization?.id explicitamente. isFetchingRef evita fetch
  // concorrente (StrictMode/double-invoke).
  useEffect(() => {
    if (user && currentOrganization?.id && !isFetchingRef.current) {
      fetchCampaigns();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, currentOrganization?.id]);

  const createCampaign = async (campaignData: CreateCampaignData) => {
    // Sem try/catch: erros propagam pro caller (pagina Campaigns), que trata
    // via toast. Setar error global aqui substituiria a lista por uma msg de erro.
    const userOrgId = currentOrganization?.id;
    if (!userOrgId) {
      throw new Error('Organização não encontrada. Recarregue a página.');
    }
    if (!user?.id) {
      throw new Error('Usuário não autenticado.');
    }

    const campaignInsertData: Record<string, any> = {
      name: campaignData.name,
      description: campaignData.description || null,
      channel_id: campaignData.channel_id,
      message_template: campaignData.message_template,
      // Fase 99: config de template de canal oficial (whatsapp_cloud); null = texto livre (UazAPI)
      template_config: (campaignData as { template_config?: unknown }).template_config ?? null,
      delay_min_seconds: Number(campaignData.delay_min_seconds) || 5,
      delay_max_seconds: Number(campaignData.delay_max_seconds) || 15,
      ...toScheduleFields(campaignData.scheduled_at),
      // Fase 27-07: marca como template (não dispara, é reutilizável em start_campaign)
      is_template: !!(campaignData as any).is_template,
      // 73-003: janela de envio (null = sem restricao)
      send_window_json: (campaignData as any).send_window_json ?? null,
      created_by: user.id,
      org_id: userOrgId
    };

    // Only include media fields when they have actual values
    if (campaignData.media_url) {
      campaignInsertData.media_url = campaignData.media_url;
    }
    if (campaignData.media_type) {
      campaignInsertData.media_type = campaignData.media_type;
    }

    const { data: campaign, error: campaignError } = await supabase
      .from('campaigns_crmecoup' as any)
      .insert([campaignInsertData])
      .select()
      .single();

    if (campaignError) {
      throw campaignError;
    }

    // Criar filtros se fornecidos
    
    if (campaignData.filters && campaignData.filters.length > 0) {
      // Processar filtros (criar contatos para números customizados)
      const processedFilters = await Promise.all(
        campaignData.filters.map(async (filter) => {
          // Se for filtro customizado, criar contatos primeiro
          if (filter.filter_type === 'custom' && filter.filter_config.custom_phones) {
            await getOrCreateContactsByPhone(
              filter.filter_config.custom_phones,
              userOrgId
            );
          }
          
          // Retornar filtro sem alteração (mantém custom_phones)
          return {
            filter_type: filter.filter_type,
            filter_config: filter.filter_config
          };
        })
      );

      const filterData = processedFilters.map(filter => ({
        campaign_id: (campaign as any).id,
        filter_type: filter.filter_type,
        filter_config: filter.filter_config
      }));

      await supabase
        .from('campaign_filters_crmecoup' as any)
        .insert(filterData)
        .select();
    }

    // Calcular total de contatos para a campanha criada
    const totalContacts = await calculateContactCount(campaign as unknown as Campaign);
    const campaignWithCount = {
      ...(campaign as unknown as Campaign),
      total_contacts: totalContacts
    };
    
    // Recarregar campanhas para atualizar a lista
    await fetchCampaigns();

    return campaignWithCount;
  };

  const updateCampaign = async (id: string, campaignData: UpdateCampaignData) => {
    try {
      setError(null);

      const updatePayload: Record<string, any> = {
        name: campaignData.name,
        description: campaignData.description,
        channel_id: campaignData.channel_id,
        message_template: campaignData.message_template,
        media_type: campaignData.media_type,
        media_url: campaignData.media_url,
        delay_min_seconds: campaignData.delay_min_seconds,
        delay_max_seconds: campaignData.delay_max_seconds,
        ...toScheduleFields(campaignData.scheduled_at), // F63 CAMP-05: UTC correto + status derivado
        updated_at: new Date().toISOString(),
      };
      if ((campaignData as any).is_template !== undefined) {
        updatePayload.is_template = !!(campaignData as any).is_template;
      }
      // 73-003: janela de envio (null limpa a restricao)
      if ('send_window_json' in campaignData) {
        updatePayload.send_window_json = (campaignData as any).send_window_json ?? null;
      }
      // Fase 99: só grava template_config quando a chave está presente no payload,
      // pra não apagar um template_config existente numa atualização parcial.
      if ('template_config' in campaignData) {
        updatePayload.template_config = (campaignData as { template_config?: unknown }).template_config ?? null;
      }

      const { error } = await supabase
        .from('campaigns_crmecoup' as any)
        .update(updatePayload)
        .eq('id', id);

      if (error) {
        throw error;
      }

      // F63 CAMP-06: persistir filtros no update (espelhar o create)
      if (campaignData.filters && campaignData.filters.length > 0) {
        for (const filter of campaignData.filters) {
          if (filter.filter_type === 'custom' && filter.filter_config?.custom_phones) {
            await getOrCreateContactsByPhone(
              filter.filter_config.custom_phones,
              currentOrganization?.id ?? ''
            );
          }
        }
        const { error: delErr } = await supabase
          .from('campaign_filters_crmecoup' as any)
          .delete()
          .eq('campaign_id', id);
        if (delErr) throw delErr;
        const { error: insErr } = await supabase
          .from('campaign_filters_crmecoup' as any)
          .insert(
            campaignData.filters.map((f) => ({
              campaign_id: id,
              filter_type: f.filter_type,
              filter_config: f.filter_config,
            }))
          );
        if (insErr) throw insErr;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar campanha');
      throw err;
    }
  };

  const deleteCampaign = async (id: string) => {
    try {
      setError(null);

      const { error } = await supabase
        .from('campaigns_crmecoup' as any)
        .delete()
        .eq('id', id);

      if (error) {
        throw error;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir campanha');
      throw err;
    }
  };

  const startCampaign = async (id: string) => {
    try {
      setError(null);

      // Chamar função para processar campanha (ela vai atualizar o status internamente)
      const { error: processError } = await supabase.functions.invoke('campaigns-process', {
        body: { action: 'start_campaign', campaign_id: id }
      });

      if (processError) {
        throw processError;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao iniciar campanha');
      throw err;
    }
  };

  const pauseCampaign = async (id: string) => {
    try {
      setError(null);

      // F63 CAMP-04: edge function e a unica fonte de verdade das transicoes
      const { error: processError } = await supabase.functions.invoke('campaigns-process', {
        body: { action: 'pause_campaign', campaign_id: id }
      });

      if (processError) {
        throw processError;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao pausar campanha');
      throw err;
    }
  };

  const resumeCampaign = async (id: string) => {
    try {
      setError(null);

      // F63 CAMP-04: edge function e a unica fonte de verdade das transicoes
      const { error: processError } = await supabase.functions.invoke('campaigns-process', {
        body: { action: 'resume_campaign', campaign_id: id }
      });

      if (processError) {
        throw processError;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao retomar campanha');
      throw err;
    }
  };

  const cancelCampaign = async (id: string) => {
    try {
      setError(null);

      // F63 CAMP-04: edge function e a unica fonte de verdade das transicoes
      const { error: processError } = await supabase.functions.invoke('campaigns-process', {
        body: { action: 'cancel_campaign', campaign_id: id }
      });

      if (processError) {
        throw processError;
      }

      // Recarregar campanhas
      await fetchCampaigns();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar campanha');
      throw err;
    }
  };

  const fetchMessages = async (campaignId: string) => {
    try {
      setError(null);

      // Fase 68-02: campaign_messages_crmecoup dropada; lendo de messages_crmecoup com campaign_id
      const { data, error } = await supabase
        .from('messages_crmecoup' as any)
        .select(`
          *,
          contacts_crmecoup (
            id,
            name,
            phone
          )
        `)
        .eq('campaign_id', campaignId)
        .order('created_at', { ascending: true });

      if (error) {
        throw error;
      }

      return (data as unknown as CampaignMessage[]) || [];
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar mensagens da campanha');
      throw err;
    }
  };

  const fetchStats = async (campaignId: string) => {
    try {
      setError(null);

      const { data, error } = await supabase
        .from('campaign_stats_crmecoup' as any)
        .select('*')
        .eq('campaign_id', campaignId)
        .single();

      if (error) {
        throw error;
      }

      return data as unknown as CampaignStats;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar estatísticas da campanha');
      throw err;
    }
  };

  // 73-006: Duplicar campanha (clone) — cria draft com mesma config + filtros
  const cloneCampaign = async (campaign: Campaign): Promise<Campaign> => {
    const userOrgId = currentOrganization?.id;
    if (!userOrgId) throw new Error('Organização não encontrada.');
    if (!user?.id) throw new Error('Usuário não autenticado.');

    const insertData: Record<string, any> = {
      org_id: userOrgId,
      name: `${campaign.name} (cópia)`,
      description: campaign.description ?? null,
      channel_id: campaign.channel_id,
      message_template: campaign.message_template,
      media_url: campaign.media_url ?? null,
      media_type: campaign.media_type ?? null,
      delay_min_seconds: campaign.delay_min_seconds,
      delay_max_seconds: campaign.delay_max_seconds,
      is_template: campaign.is_template ?? false,
      status: 'draft',
      scheduled_at: null,
      started_at: null,
      completed_at: null,
      sent_count: 0,
      failed_count: 0,
      delivered_count: 0,
      read_count: 0,
      replied_count: 0,
      created_by: user.id,
    };

    const { data: newCampaign, error: campErr } = await supabase
      .from('campaigns_crmecoup' as any)
      .insert([insertData])
      .select()
      .single();

    if (campErr) throw campErr;

    // Copiar filtros da campanha original
    const { data: filters } = await supabase
      .from('campaign_filters_crmecoup' as any)
      .select('filter_type, filter_config')
      .eq('campaign_id', campaign.id);

    if (filters && filters.length > 0) {
      const { error: filtErr } = await supabase
        .from('campaign_filters_crmecoup' as any)
        .insert(
          (filters as any[]).map((f) => ({
            campaign_id: (newCampaign as any).id,
            filter_type: f.filter_type,
            filter_config: f.filter_config,
          }))
        );
      if (filtErr) throw filtErr;
    }

    await fetchCampaigns();
    return newCampaign as unknown as Campaign;
  };

  // 73-005: Envio de teste (1 mensagem ad-hoc, sem criar campanha)
  const sendTest = async (
    channelId: string,
    phone: string,
    messageTemplate: string,
    mediaUrl?: string,
    mediaType?: string,
    sampleContactId?: string
  ): Promise<{ success: boolean; sent: boolean; provider_response?: unknown }> => {
    const { data, error: invokeError } = await supabase.functions.invoke('campaigns-process', {
      body: {
        action: 'test_send',
        channel_id: channelId,
        phone,
        message_template: messageTemplate,
        media_url: mediaUrl,
        media_type: mediaType,
        sample_contact_id: sampleContactId,
      },
    });

    if (invokeError) {
      throw new Error(invokeError.message || 'Erro ao enviar teste');
    }

    return data as { success: boolean; sent: boolean; provider_response?: unknown };
  };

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
    sendTest,
    cloneCampaign,
    refetch: fetchCampaigns
  };
}