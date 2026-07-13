/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';

export interface DashboardMetrics {
  // Conversas
  activeConversations: number;
  unassignedConversations: number;
  assignedConversations: number;
  totalConversations: number;
  unreadConversations: number;
  
  // Tempo de Resposta
  averageFirstResponseTime: number; // em minutos
  
  // Contatos
  newContacts: number;
  totalContacts: number;
  
  // Deals e Vendas
  closedDeals: number;
  totalSalesValue: number;
  dealsInProgress: number;
  totalDealsValue: number;
  
  // Taxa de conversão (deals fechados / total de contatos)
  conversionRate: number;
  
  // Comparação com período anterior (para mostrar % de crescimento)
  previousPeriod: {
    activeConversations: number;
    newContacts: number;
    closedDeals: number;
    totalSalesValue: number;
    unreadConversations: number;
    averageFirstResponseTime: number;
  };
}

export interface RecentActivity {
  id: string;
  type: 'conversation' | 'deal' | 'contact';
  title: string;
  description: string;
  created_at: string;
  contact_name?: string;
}

export interface DateFilter {
  type: 'preset' | 'custom';
  preset?: '7d' | '14d' | '30d' | '90d';
  customStart?: Date;
  customEnd?: Date;
}

export interface DateRange {
  start: Date;
  end: Date;
}

export function useDashboardMetrics(dateFilter?: DateFilter) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentActivities, setRecentActivities] = useState<RecentActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [, setLastFetch] = useState<number>(0);
  const { currentOrganization } = useOrganizationContext();

  const orgId = currentOrganization?.id || null;


  useEffect(() => {
    if (orgId) {
      fetchDashboardMetrics();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, dateFilter?.type, dateFilter?.preset, dateFilter?.customStart?.getTime(), dateFilter?.customEnd?.getTime()]);

  // Função para converter DateFilter em DateRange
  const getDateRangeFromFilter = (filter?: DateFilter): DateRange => {
    const now = new Date();
    
    if (!filter || filter.type === 'preset') {
      const preset = filter?.preset || '30d';
      const days = parseInt(preset.replace('d', ''));
      const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      return { start, end: now };
    } else {
      return {
        start: filter.customStart || new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
        end: filter.customEnd || now
      };
    }
  };

  // Função para calcular tempo médio de primeira resposta (otimizada)
  const calculateAverageFirstResponseTime = async (conversations: any[], dateRange: DateRange): Promise<number> => {
    if (!conversations.length) return 0;

    try {
      // Buscar todas as mensagens do período de uma vez
      const conversationIds = conversations.map(c => c.id);
      
      const { data: allMessages, error: messagesError } = await supabase
        .from('messages_crmecoup')
        .select('conversation_id, direction, created_at')
        .in('conversation_id', conversationIds)
        .gte('created_at', dateRange.start.toISOString())
        .lte('created_at', dateRange.end.toISOString())
        .order('created_at', { ascending: true });

      if (messagesError) {
        return 0;
      }

      if (!allMessages?.length) return 0;

      // Agrupar mensagens por conversa
      const messagesByConversation = allMessages.reduce((acc, msg) => {
        if (!acc[msg.conversation_id]) {
          acc[msg.conversation_id] = [];
        }
        acc[msg.conversation_id].push(msg);
        return acc;
      }, {} as Record<string, any[]>);

      // Calcular tempos de resposta para cada conversa
      const responseTimes: number[] = [];

      Object.entries(messagesByConversation).forEach(([, messages]) => {
        // Encontrar primeira mensagem de entrada
        const firstInMessage = messages.find(msg => msg.direction === 'in');
        if (!firstInMessage) return;

        // Encontrar primeira mensagem de saída após a entrada
        const firstOutMessage = messages.find(msg => 
          msg.direction === 'out' && 
          new Date(msg.created_at) > new Date(firstInMessage.created_at)
        );

        if (firstOutMessage) {
          const responseTime = new Date(firstOutMessage.created_at).getTime() - new Date(firstInMessage.created_at).getTime();
          responseTimes.push(responseTime / (1000 * 60)); // Converter para minutos
        }
      });

      const averageTime = responseTimes.length > 0 
        ? responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length 
        : 0;

      return averageTime;
    } catch (error) {
      return 0;
    }
  };

  // Função para formatar tempo em formato legível
  const formatResponseTime = (minutes: number): string => {
    if (minutes < 60) {
      return `${Math.round(minutes)}min`;
    } else if (minutes < 1440) { // 24 horas
      const hours = Math.floor(minutes / 60);
      const remainingMinutes = Math.round(minutes % 60);
      return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}min` : `${hours}h`;
    } else {
      const days = Math.floor(minutes / 1440);
      const remainingHours = Math.floor((minutes % 1440) / 60);
      const remainingMinutes = Math.round(minutes % 60);
      
      if (remainingHours > 0) {
        return remainingMinutes > 0 ? `${days}d ${remainingHours}h ${remainingMinutes}min` : `${days}d ${remainingHours}h`;
      } else {
        return remainingMinutes > 0 ? `${days}d ${remainingMinutes}min` : `${days}d`;
      }
    }
  };

  const fetchDashboardMetrics = async () => {
    try {
      setLoading(true);
      setError(null);

      const dateRange = getDateRangeFromFilter(dateFilter);
      const now = dateRange.end;
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

      const [
        conversationsResult,
        contactsResult,
        dealsResult,
        stagesResult,
      ] = await Promise.all([
        supabase
          .from('conversations_crmecoup')
          .select('id, status, assignee_id, created_at, is_read')
          .eq('org_id', orgId!)
          .gte('created_at', dateRange.start.toISOString())
          .lte('created_at', dateRange.end.toISOString()),
        supabase
          .from('contacts_crmecoup')
          .select('id, created_at')
          .eq('org_id', orgId!)
          .gte('created_at', dateRange.start.toISOString())
          .lte('created_at', dateRange.end.toISOString()),
        supabase
          .from('deals_crmecoup')
          .select(`
            id,
            value,
            created_at,
            updated_at,
            stage_id,
            stages_crmecoup(name, position, count_in_metrics),
            pipelines_crmecoup(name)
          `)
          .eq('org_id', orgId!)
          .gte('created_at', dateRange.start.toISOString())
          .lte('created_at', dateRange.end.toISOString()),
        supabase
          .from('stages_crmecoup')
          .select('id, name, position, pipeline_id')
          .eq('org_id', orgId!)
          .order('position', { ascending: false }),
      ]);

      if (conversationsResult.error) throw conversationsResult.error;
      if (contactsResult.error) throw contactsResult.error;
      if (dealsResult.error) throw dealsResult.error;
      if (stagesResult.error) throw stagesResult.error;

      const conversations = conversationsResult.data;
      const contacts = contactsResult.data;
      const deals = dealsResult.data;

      // Calcular métricas atuais
      // Conversas ativas = abertas + atribuídas (exclui apenas as fechadas)
      const activeConversations = conversations?.filter(c => c.status === 'open' || c.status === 'assigned').length || 0;
      const unassignedConversations = conversations?.filter(c => c.status === 'open').length || 0;
      const assignedConversations = conversations?.filter(c => c.status === 'assigned').length || 0;
      const totalConversations = conversations?.length || 0;
      const unreadConversations = conversations?.filter(c => c.is_read === false).length || 0;

      const newContacts = contacts?.filter(c => new Date(c.created_at) >= thirtyDaysAgo).length || 0;
      const totalContacts = contacts?.length || 0;

      const closedDeals = deals?.filter(d => {
        const dealStages = d as any;
        if (!dealStages.stages_crmecoup) return false;
        
        const stageName = dealStages.stages_crmecoup.name.toLowerCase();
        return stageName.includes('fechado') || 
               stageName.includes('ganho') || 
               stageName.includes('won') || 
               stageName.includes('closed') ||
               stageName.includes('vendido') ||
               stageName.includes('finalizado');
      }).length || 0;

      // Filtrar deals de estágios que contam para métricas (excluindo fechados)
      const dealsInProgressFromMetricStages = deals?.filter(d => {
        const dealData = d as any;
        const stage = dealData.stages_crmecoup;
        
        if (!stage) return false;
        
        // Verifica se o estágio conta para métricas
        const isFromMetricStage = stage.count_in_metrics === true;
        
        // Verifica se é um estágio de fechamento
        const isClosed = (() => {
          const stageName = stage.name.toLowerCase();
          return stageName.includes('fechado') || 
                 stageName.includes('ganho') || 
                 stageName.includes('won') || 
                 stageName.includes('closed') ||
                 stageName.includes('vendido') ||
                 stageName.includes('finalizado');
        })();
        
        return isFromMetricStage && !isClosed;
      }).length || 0;
      
      const dealsInProgress = dealsInProgressFromMetricStages;

      const totalSalesValue = deals?.filter(d => {
        const dealStages = d as any;
        if (!dealStages.stages_crmecoup) return false;
        
        const stageName = dealStages.stages_crmecoup.name.toLowerCase();
        return stageName.includes('fechado') || 
               stageName.includes('ganho') || 
               stageName.includes('won') || 
               stageName.includes('closed') ||
               stageName.includes('vendido') ||
               stageName.includes('finalizado');
      }).reduce((sum, deal) => sum + (deal.value || 0), 0) || 0;

      // Total de valor apenas de deals em estágios que contam para métricas
      const totalDealsValue = deals?.filter(d => {
        const dealData = d as any;
        return dealData.stages_crmecoup?.count_in_metrics === true;
      }).reduce((sum, deal) => sum + (deal.value || 0), 0) || 0;

      const conversionRate = totalContacts > 0 ? (closedDeals / totalContacts) * 100 : 0;

      // Calcular tempo médio de primeira resposta
      const averageFirstResponseTime = await calculateAverageFirstResponseTime(conversations || [], dateRange);

      // Calcular métricas do período anterior (para comparação)
      const previousActiveConversations = conversations?.filter(c => 
        (c.status === 'open' || c.status === 'assigned') && new Date(c.created_at) < thirtyDaysAgo
      ).length || 0;

      const previousUnreadConversations = conversations?.filter(c => 
        c.is_read === false && new Date(c.created_at) < thirtyDaysAgo
      ).length || 0;

      const previousNewContacts = contacts?.filter(c => {
        const createdAt = new Date(c.created_at);
        return createdAt >= sixtyDaysAgo && createdAt < thirtyDaysAgo;
      }).length || 0;

      const previousClosedDeals = deals?.filter(d => {
        const dealStages = d as any;
        const updatedAt = new Date(d.updated_at);
        if (updatedAt >= thirtyDaysAgo || !dealStages.stages_crmecoup) return false;
        
        const stageName = dealStages.stages_crmecoup.name.toLowerCase();
        return stageName.includes('fechado') || 
               stageName.includes('ganho') || 
               stageName.includes('won') || 
               stageName.includes('closed') ||
               stageName.includes('vendido') ||
               stageName.includes('finalizado');
      }).length || 0;

      const previousTotalSalesValue = deals?.filter(d => {
        const dealStages = d as any;
        const updatedAt = new Date(d.updated_at);
        if (updatedAt >= thirtyDaysAgo || !dealStages.stages_crmecoup) return false;
        
        const stageName = dealStages.stages_crmecoup.name.toLowerCase();
        return stageName.includes('fechado') || 
               stageName.includes('ganho') || 
               stageName.includes('won') || 
               stageName.includes('closed') ||
               stageName.includes('vendido') ||
               stageName.includes('finalizado');
      }).reduce((sum, deal) => sum + (deal.value || 0), 0) || 0;

      // Calcular tempo médio de primeira resposta do período anterior
      const previousDateRange = {
        start: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
        end: thirtyDaysAgo
      };
      const previousConversations = conversations?.filter(c => 
        new Date(c.created_at) >= previousDateRange.start && new Date(c.created_at) < previousDateRange.end
      ) || [];
      const previousAverageFirstResponseTime = await calculateAverageFirstResponseTime(previousConversations, previousDateRange);

      const dashboardMetrics: DashboardMetrics = {
        activeConversations,
        unassignedConversations,
        assignedConversations,
        totalConversations,
        unreadConversations,
        averageFirstResponseTime,
        newContacts,
        totalContacts,
        closedDeals,
        totalSalesValue,
        dealsInProgress,
        totalDealsValue,
        conversionRate,
        previousPeriod: {
          activeConversations: previousActiveConversations,
          newContacts: previousNewContacts,
          closedDeals: previousClosedDeals,
          totalSalesValue: previousTotalSalesValue,
          unreadConversations: previousUnreadConversations,
          averageFirstResponseTime: previousAverageFirstResponseTime,
        }
      };

      setMetrics(dashboardMetrics);
      setLastFetch(Date.now());

      // Buscar atividades recentes
      await fetchRecentActivities();

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching dashboard metrics');
    } finally {
      setLoading(false);
    }
  };

  const fetchRecentActivities = async () => {
    try {
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const [recentConvResult, recentDealsResult, recentContactsResult] = await Promise.all([
        supabase
          .from('conversations_crmecoup')
          .select(`
            id,
            created_at,
            status,
            contacts_crmecoup(name)
          `)
          .eq('org_id', orgId!)
          .gte('created_at', oneDayAgo.toISOString())
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('deals_crmecoup')
          .select(`
            id,
            title,
            created_at,
            updated_at,
            contacts_crmecoup(name),
            stages_crmecoup(name)
          `)
          .eq('org_id', orgId!)
          .gte('updated_at', oneDayAgo.toISOString())
          .order('updated_at', { ascending: false })
          .limit(5),
        supabase
          .from('contacts_crmecoup')
          .select('id, name, created_at')
          .eq('org_id', orgId!)
          .gte('created_at', oneDayAgo.toISOString())
          .order('created_at', { ascending: false })
          .limit(3),
      ]);

      if (recentConvResult.error) throw recentConvResult.error;
      if (recentDealsResult.error) throw recentDealsResult.error;
      if (recentContactsResult.error) throw recentContactsResult.error;

      const recentConversations = recentConvResult.data;
      const recentDeals = recentDealsResult.data;
      const recentContacts = recentContactsResult.data;

      const activities: RecentActivity[] = [];

      // Adicionar atividades de conversas
      recentConversations?.forEach(conv => {
        const contactData = conv as any;
        activities.push({
          id: `conv-${conv.id}`,
          type: 'conversation',
          title: 'Nova conversa iniciada',
          description: `${contactData.contacts_crmecoup?.name || 'Contato'} • há ${getTimeAgo(conv.created_at)}`,
          created_at: conv.created_at,
          contact_name: contactData.contacts_crmecoup?.name
        });
      });

      // Adicionar atividades de deals
      recentDeals?.forEach(deal => {
        const dealData = deal as any;
        activities.push({
          id: `deal-${deal.id}`,
          type: 'deal',
          title: `Deal "${deal.title}" atualizado`,
          description: `${dealData.contacts_crmecoup?.name || 'Contato'} • ${dealData.stages_crmecoup?.name || 'Stage'} • há ${getTimeAgo(deal.updated_at)}`,
          created_at: deal.updated_at,
          contact_name: dealData.contacts_crmecoup?.name
        });
      });

      // Adicionar atividades de contatos
      recentContacts?.forEach(contact => {
        activities.push({
          id: `contact-${contact.id}`,
          type: 'contact',
          title: 'Novo contato adicionado',
          description: `${contact.name || 'Contato'} • há ${getTimeAgo(contact.created_at)}`,
          created_at: contact.created_at,
          contact_name: contact.name ?? undefined
        });
      });

      // Ordenar por data mais recente
      activities.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      setRecentActivities(activities.slice(0, 10));

    } catch (err) {
      // Silently handle error
    }
  };

  const getTimeAgo = (dateString: string): string => {
    const now = new Date();
    const date = new Date(dateString);
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));

    if (diffInMinutes < 1) return 'agora';
    if (diffInMinutes < 60) return `${diffInMinutes} minutos`;
    
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours} horas`;
    
    const diffInDays = Math.floor(diffInHours / 24);
    return `${diffInDays} dias`;
  };

  const calculateGrowthPercentage = (current: number, previous: number): string => {
    if (previous === 0) return current > 0 ? '+100%' : '0%';
    const growth = ((current - previous) / previous) * 100;
    return growth >= 0 ? `+${growth.toFixed(1)}%` : `${growth.toFixed(1)}%`;
  };

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  return {
    metrics,
    recentActivities,
    loading,
    error,
    fetchDashboardMetrics,
    calculateGrowthPercentage,
    formatCurrency,
    formatResponseTime,
  };
}
