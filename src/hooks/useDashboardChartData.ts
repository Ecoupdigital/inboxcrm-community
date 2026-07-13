/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { DateFilter } from '@/hooks/useDashboardMetrics';

// --- Types ---

export interface MonthlyDealData {
  month: string; // "Jan", "Fev", etc.
  monthFull: string;
  created: number;
  won: number;
  lost: number;
}

export interface AttendantDealStats {
  userId: string;
  name: string;
  email: string;
  dealsCount: number;
  averageTicket: number;
  totalValue: number;
}

export interface AttendantShareData {
  name: string;
  value: number;
  color: string;
}

export interface RecentDeal {
  id: string;
  title: string;
  value: number;
  contactName: string;
  contactEmail: string;
  assigneeName: string;
  stageName: string;
  stagePosition: number;
  totalStages: number;
  createdAt: string;
  isOpen: boolean;
}

export interface ConversationStats {
  total: number;
  finished: number;
  openStarted: number;
  openWaiting: number;
}

export interface HourlyHeatmapData {
  day: number; // 0=Sunday, 6=Saturday
  dayLabel: string;
  hour: number;
  count: number;
}

export interface ConversationsByDate {
  date: string;
  count: number;
}

export interface ResponseTimeData {
  range: string;
  count: number;
}

export interface DepartmentStats {
  name: string;
  finished: number;
  open: number;
  averageTime: number;
}

export interface ActivityByDate {
  date: string;
  count: number;
}

export interface ActivityByType {
  type: string;
  count: number;
}

export interface ActivityAttendantStats {
  name: string;
  total: number;
  open: number;
  finished: number;
  overdue: number;
  averageTime: number;
}

export interface ActivityTypeStats {
  type: string;
  total: number;
  open: number;
  finished: number;
  overdue: number;
  averageTime: number;
}

// --- Helpers ---

const PAGE_SIZE = 1000;

async function fetchAllRows<T>(
  buildPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildPage(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return all;
}

const MONTH_LABELS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MONTH_FULL = ['Janeiro', 'Fevereiro', 'Marco', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
const CHART_COLORS = ['#4F7BF6', '#22C55E', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316'];

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  contact: 'Contato',
  deal: 'Negociação',
  conversation: 'Conversa',
  deal_auto_created: 'Negociação (criada auto.)',
  automation: 'Automação',
  campaign: 'Campanha',
};

function translateActivityType(type: string): string {
  return ACTIVITY_TYPE_LABELS[type] || type;
}

function isWonStage(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('ganho') || lower.includes('won') || lower.includes('fechado') || lower.includes('vendido') || lower.includes('finalizado');
}

function isLostStage(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes('perdido') || lower.includes('lost') || lower.includes('cancelado');
}

function getDateRange(filter?: DateFilter): { start: Date; end: Date } {
  const now = new Date();
  if (!filter || filter.type === 'preset') {
    const days = parseInt((filter?.preset || '30d').replace('d', ''));
    const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    return { start, end: now };
  }
  return {
    start: filter.customStart || new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    end: filter.customEnd || now,
  };
}

// --- Hook ---

export function useDashboardChartData(dateFilter?: DateFilter) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id || null;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Deals tab
  const [monthlyDeals, setMonthlyDeals] = useState<MonthlyDealData[]>([]);
  const [attendantDealStats, setAttendantDealStats] = useState<AttendantDealStats[]>([]);
  const [attendantShareData, setAttendantShareData] = useState<AttendantShareData[]>([]);
  const [recentDeals, setRecentDeals] = useState<RecentDeal[]>([]);
  const [dealsKPI, setDealsKPI] = useState({
    totalCount: 0,
    totalValue: 0,
    wonCount: 0,
    wonValue: 0,
    lostCount: 0,
    lostValue: 0,
    openCount: 0,
    openValue: 0,
    prevTotalValue: 0,
    prevWonValue: 0,
    prevLostValue: 0,
    prevOpenValue: 0,
  });
  const [sparklineData, setSparklineData] = useState<{ total: number[]; won: number[]; lost: number[]; open: number[] }>({
    total: [],
    won: [],
    lost: [],
    open: [],
  });

  // Conversations tab
  const [conversationStats, setConversationStats] = useState<ConversationStats>({ total: 0, finished: 0, openStarted: 0, openWaiting: 0 });
  const [conversationsByDate, setConversationsByDate] = useState<ConversationsByDate[]>([]);
  const [heatmapData, setHeatmapData] = useState<HourlyHeatmapData[]>([]);
  const [responseTimeData, setResponseTimeData] = useState<ResponseTimeData[]>([]);
  const [startTimeData, setStartTimeData] = useState<ResponseTimeData[]>([]);
  const [conversationsByAttendant, setConversationsByAttendant] = useState<AttendantShareData[]>([]);

  // Activities tab
  const [activitiesByDate, setActivitiesByDate] = useState<ActivityByDate[]>([]);
  const [activitiesByAttendant, setActivitiesByAttendant] = useState<AttendantShareData[]>([]);
  const [activitiesByType, setActivitiesByType] = useState<ActivityByType[]>([]);
  const [activityAttendantStats, setActivityAttendantStats] = useState<ActivityAttendantStats[]>([]);
  const [activityTypeStats, setActivityTypeStats] = useState<ActivityTypeStats[]>([]);

  const fetchAll = useCallback(async () => {
    if (!orgId) return;

    setLoading(true);
    setError(null);

    try {
      const range = getDateRange(dateFilter);
      const periodLength = range.end.getTime() - range.start.getTime();
      const prevRange = {
        start: new Date(range.start.getTime() - periodLength),
        end: new Date(range.start.getTime()),
      };

      // Fetch profiles for attendant names
      const { data: memberships } = await supabase
        .from('memberships_crmecoup')
        .select('user_id, role')
        .eq('org_id', orgId);

      const userIds = memberships?.map(m => m.user_id) || [];

      const profilesMap: Record<string, { nome: string; email: string }> = {};
      if (userIds.length > 0) {
        const { data: profiles, error: profErr } = await supabase
          .from('profiles_crmecoup')
          .select('user_id, nome, email')
          .in('user_id', userIds);

        if (profErr) console.error('[useDashboardChartData] profiles error:', profErr);

        if (profiles) {
          profiles.forEach(p => {
            profilesMap[p.user_id] = { nome: p.nome, email: p.email };
          });
        }
      }

      // --- DEALS DATA ---
      const deals = await fetchAllRows((from, to) =>
        supabase
          .from('deals_crmecoup')
          .select(`
            id, title, value, created_at, updated_at, stage_id, contact_id, assignee_id, pipeline_id,
            stages_crmecoup(id, name, position, pipeline_id),
            contacts_crmecoup(id, name, email)
          `)
          .eq('org_id', orgId)
          .gte('created_at', range.start.toISOString())
          .lte('created_at', range.end.toISOString())
          .order('created_at', { ascending: false })
          .range(from, to)
      );

      // Previous period deals for comparison
      const prevDeals = await fetchAllRows((from, to) =>
        supabase
          .from('deals_crmecoup')
          .select(`
            id, value, stage_id,
            stages_crmecoup(name)
          `)
          .eq('org_id', orgId)
          .gte('created_at', prevRange.start.toISOString())
          .lt('created_at', prevRange.end.toISOString())
          .range(from, to)
      );

      // Fetch all stages for the org to know total per pipeline
      const { data: allStages } = await supabase
        .from('stages_crmecoup')
        .select('id, name, position, pipeline_id')
        .eq('org_id', orgId)
        .order('position', { ascending: true });

      const stagesPerPipeline: Record<string, number> = {};
      if (allStages) {
        allStages.forEach(s => {
          stagesPerPipeline[s.pipeline_id] = (stagesPerPipeline[s.pipeline_id] || 0) + 1;
        });
      }

      // Process deals
      const typedDeals = deals as any[];

      let totalCount = 0, totalValue = 0;
      let wonCount = 0, wonValue = 0;
      let lostCount = 0, lostValue = 0;
      let openCount = 0, openValue = 0;

      const monthlyMap: Record<string, { created: number; won: number; lost: number }> = {};
      const attendantMap: Record<string, { count: number; totalValue: number }> = {};

      typedDeals.forEach(deal => {
        const val = deal.value || 0;
        const stageName = deal.stages_crmecoup?.name || '';
        totalCount++;
        totalValue += val;

        // Fase 68-05 GESTAO-17/27: lost tem precedência sobre won
        // (evita "Fechado Perdido" ser contado como venda)
        if (isLostStage(stageName)) {
          lostCount++;
          lostValue += val;
        } else if (isWonStage(stageName)) {
          wonCount++;
          wonValue += val;
        } else {
          openCount++;
          openValue += val;
        }

        // Monthly aggregation
        const monthIdx = new Date(deal.created_at).getMonth();
        const year = new Date(deal.created_at).getFullYear();
        const key = `${year}-${monthIdx}`;
        if (!monthlyMap[key]) monthlyMap[key] = { created: 0, won: 0, lost: 0 };
        monthlyMap[key].created++;
        if (isLostStage(stageName)) monthlyMap[key].lost++;
        else if (isWonStage(stageName)) monthlyMap[key].won++;

        // Attendant aggregation
        if (deal.assignee_id) {
          if (!attendantMap[deal.assignee_id]) attendantMap[deal.assignee_id] = { count: 0, totalValue: 0 };
          attendantMap[deal.assignee_id].count++;
          attendantMap[deal.assignee_id].totalValue += val;
        }
      });

      // Previous period KPIs
      const typedPrevDeals = prevDeals as any[];
      let prevTotalValue = 0, prevWonValue = 0, prevLostValue = 0, prevOpenValue = 0;
      typedPrevDeals.forEach(deal => {
        const val = deal.value || 0;
        const stageName = deal.stages_crmecoup?.name || '';
        prevTotalValue += val;
        // Fase 68-05: lost antes de won (mesma precedência)
        if (isLostStage(stageName)) prevLostValue += val;
        else if (isWonStage(stageName)) prevWonValue += val;
        else prevOpenValue += val;
      });

      setDealsKPI({
        totalCount, totalValue, wonCount, wonValue, lostCount, lostValue, openCount, openValue,
        prevTotalValue, prevWonValue, prevLostValue, prevOpenValue,
      });

      // Monthly deals - generate data for last 6 months
      const monthlyArr: MonthlyDealData[] = [];
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const entry = monthlyMap[key] || { created: 0, won: 0, lost: 0 };
        monthlyArr.push({
          month: MONTH_LABELS[d.getMonth()],
          monthFull: MONTH_FULL[d.getMonth()],
          created: entry.created,
          won: entry.won,
          lost: entry.lost,
        });
      }
      setMonthlyDeals(monthlyArr);

      // Sparklines - weekly data for last 8 weeks
      const weeklyTotal: number[] = [];
      const weeklyWon: number[] = [];
      const weeklyLost: number[] = [];
      const weeklyOpen: number[] = [];
      for (let w = 7; w >= 0; w--) {
        const weekStart = new Date(now.getTime() - (w + 1) * 7 * 24 * 60 * 60 * 1000);
        const weekEnd = new Date(now.getTime() - w * 7 * 24 * 60 * 60 * 1000);
        let wTotal = 0, wWon = 0, wLost = 0, wOpen = 0;
        typedDeals.forEach(deal => {
          const createdAt = new Date(deal.created_at);
          if (createdAt >= weekStart && createdAt < weekEnd) {
            const sn = deal.stages_crmecoup?.name || '';
            wTotal++;
            // Fase 68-05: lost antes de won
            if (isLostStage(sn)) wLost++;
            else if (isWonStage(sn)) wWon++;
            else wOpen++;
          }
        });
        weeklyTotal.push(wTotal);
        weeklyWon.push(wWon);
        weeklyLost.push(wLost);
        weeklyOpen.push(wOpen);
      }
      setSparklineData({ total: weeklyTotal, won: weeklyWon, lost: weeklyLost, open: weeklyOpen });

      // Attendant stats
      const attendantStatsArr: AttendantDealStats[] = Object.entries(attendantMap)
        .map(([userId, stats]) => ({
          userId,
          name: profilesMap[userId]?.nome || 'Sem atribuicao',
          email: profilesMap[userId]?.email || '',
          dealsCount: stats.count,
          averageTicket: stats.count > 0 ? stats.totalValue / stats.count : 0,
          totalValue: stats.totalValue,
        }))
        .sort((a, b) => b.dealsCount - a.dealsCount);
      setAttendantDealStats(attendantStatsArr);

      // Donut chart for attendant share
      const shareData: AttendantShareData[] = attendantStatsArr.slice(0, 8).map((att, idx) => ({
        name: att.name,
        value: att.dealsCount,
        color: CHART_COLORS[idx % CHART_COLORS.length],
      }));
      setAttendantShareData(shareData);

      // Recent deals
      const recentDealsArr: RecentDeal[] = typedDeals.slice(0, 10).map(deal => ({
        id: deal.id,
        title: deal.title,
        value: deal.value || 0,
        contactName: deal.contacts_crmecoup?.name || 'Sem contato',
        contactEmail: deal.contacts_crmecoup?.email || '',
        assigneeName: deal.assignee_id ? (profilesMap[deal.assignee_id]?.nome || 'Sem atribuicao') : 'Sem atribuicao',
        stageName: deal.stages_crmecoup?.name || 'Sem etapa',
        stagePosition: deal.stages_crmecoup?.position || 0,
        totalStages: stagesPerPipeline[deal.pipeline_id] || 1,
        createdAt: deal.created_at,
        isOpen: !isWonStage(deal.stages_crmecoup?.name || '') && !isLostStage(deal.stages_crmecoup?.name || ''),
      }));
      setRecentDeals(recentDealsArr);

      // --- CONVERSATIONS DATA ---
      const conversations = await fetchAllRows((from, to) =>
        supabase
          .from('conversations_crmecoup')
          .select('id, status, assignee_id, created_at, last_message_at')
          .eq('org_id', orgId)
          .gte('created_at', range.start.toISOString())
          .lte('created_at', range.end.toISOString())
          .range(from, to)
      );

      const convs = conversations;
      const finished = convs.filter(c => c.status === 'closed' || c.status === 'resolved').length;
      const openStarted = convs.filter(c => (c.status === 'open' || c.status === 'assigned') && c.assignee_id !== null).length;
      const openWaiting = convs.filter(c => c.status === 'open' && c.assignee_id === null).length;

      setConversationStats({
        total: convs.length,
        finished,
        openStarted,
        openWaiting,
      });

      // Conversations by date
      const convDateMap: Record<string, number> = {};
      convs.forEach(c => {
        const dateKey = new Date(c.created_at).toISOString().split('T')[0];
        convDateMap[dateKey] = (convDateMap[dateKey] || 0) + 1;
      });
      const convByDateArr = Object.entries(convDateMap)
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date));
      setConversationsByDate(convByDateArr);

      // Heatmap data
      const heatmap: HourlyHeatmapData[] = [];
      const heatmapMap: Record<string, number> = {};
      convs.forEach(c => {
        const d = new Date(c.created_at);
        const key = `${d.getDay()}-${d.getHours()}`;
        heatmapMap[key] = (heatmapMap[key] || 0) + 1;
      });
      for (let day = 0; day < 7; day++) {
        for (let hour = 0; hour < 24; hour++) {
          const key = `${day}-${hour}`;
          heatmap.push({
            day,
            dayLabel: DAY_LABELS[day],
            hour,
            count: heatmapMap[key] || 0,
          });
        }
      }
      setHeatmapData(heatmap);

      // Conversations by attendant (donut)
      const convAttMap: Record<string, number> = {};
      convs.forEach(c => {
        if (c.assignee_id) {
          convAttMap[c.assignee_id] = (convAttMap[c.assignee_id] || 0) + 1;
        }
      });
      const convByAttArr: AttendantShareData[] = Object.entries(convAttMap)
        .map(([userId, count], idx) => ({
          name: profilesMap[userId]?.nome || 'Sem atribuicao',
          value: count,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 8);
      setConversationsByAttendant(convByAttArr);

      // Response time and start time distribution (simulated from message data)
      // We'll bucket response times into ranges
      const responseTimeBuckets = [
        { range: '< 1min', max: 1, count: 0 },
        { range: '1-5min', max: 5, count: 0 },
        { range: '5-15min', max: 15, count: 0 },
        { range: '15-30min', max: 30, count: 0 },
        { range: '30-60min', max: 60, count: 0 },
        { range: '> 1h', max: Infinity, count: 0 },
      ];

      // For response time, we need messages data - fetch a sample
      if (convs.length > 0) {
        const convIds = convs.slice(0, 50).map(c => c.id);
        const { data: messages } = await supabase
          .from('messages_crmecoup')
          .select('conversation_id, direction, created_at')
          .in('conversation_id', convIds)
          .order('created_at', { ascending: true });

        if (messages && messages.length > 0) {
          const msgByConv: Record<string, any[]> = {};
          messages.forEach(m => {
            if (!msgByConv[m.conversation_id]) msgByConv[m.conversation_id] = [];
            msgByConv[m.conversation_id].push(m);
          });

          Object.values(msgByConv).forEach(msgs => {
            const firstIn = msgs.find(m => m.direction === 'in');
            if (!firstIn) return;
            const firstOut = msgs.find(m => m.direction === 'out' && new Date(m.created_at) > new Date(firstIn.created_at));
            if (!firstOut) return;
            const diffMinutes = (new Date(firstOut.created_at).getTime() - new Date(firstIn.created_at).getTime()) / 60000;

            let placed = false;
            for (const bucket of responseTimeBuckets) {
              if (diffMinutes <= bucket.max && !placed) {
                bucket.count++;
                placed = true;
              }
            }
          });
        }
      }

      setResponseTimeData(responseTimeBuckets.map(b => ({ range: b.range, count: b.count })));
      // Fase 68-05 GESTAO-28: usar dados reais, sem subtração aleatória
      setStartTimeData(responseTimeBuckets.map(b => ({ range: b.range, count: b.count })));

      // --- ACTIVITIES DATA ---
      const activities = await fetchAllRows((from, to) =>
        supabase
          .from('activities_crmecoup')
          .select('id, type, payload_json, created_at')
          .eq('org_id', orgId)
          .gte('created_at', range.start.toISOString())
          .lte('created_at', range.end.toISOString())
          .order('created_at', { ascending: false })
          .range(from, to)
      );

      const acts = activities;

      // Activities by date
      const actDateMap: Record<string, number> = {};
      acts.forEach(a => {
        const dateKey = new Date(a.created_at).toISOString().split('T')[0];
        actDateMap[dateKey] = (actDateMap[dateKey] || 0) + 1;
      });
      setActivitiesByDate(
        Object.entries(actDateMap)
          .map(([date, count]) => ({ date, count }))
          .sort((a, b) => a.date.localeCompare(b.date))
      );

      // Activities by type
      const actTypeMap: Record<string, number> = {};
      acts.forEach(a => {
        actTypeMap[a.type] = (actTypeMap[a.type] || 0) + 1;
      });
      setActivitiesByType(
        Object.entries(actTypeMap)
          .map(([type, count]) => ({ type: translateActivityType(type), count }))
          .sort((a, b) => b.count - a.count)
      );

      // Activities by attendant (from payload_json)
      const actAttMap: Record<string, number> = {};
      acts.forEach(a => {
        const payload = a.payload_json as any;
        const attName = payload?.contact_name || a.type;
        actAttMap[attName] = (actAttMap[attName] || 0) + 1;
      });
      setActivitiesByAttendant(
        Object.entries(actAttMap)
          .map(([name, count], idx) => ({
            name,
            value: count,
            color: CHART_COLORS[idx % CHART_COLORS.length],
          }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 8)
      );

      // Activity attendant stats
      // Fase 68-05 GESTAO-28: remover open/finished estimados (30/70 fabricado)
      // só reportamos o total real; breakdown por status requer campo status na tabela (fase futura)
      const actTypeStatsArr: ActivityTypeStats[] = Object.entries(actTypeMap).map(([type, total]) => ({
        type: translateActivityType(type),
        total,
        open: 0,
        finished: total,
        overdue: 0,
        averageTime: 0,
      }));
      setActivityTypeStats(actTypeStatsArr);

      // Activity attendant stats from deals assignees cross-referenced
      const actAttStatsArr: ActivityAttendantStats[] = attendantStatsArr.slice(0, 10).map(att => {
        const attActivities = acts.filter(a => {
          const payload = a.payload_json as any;
          return payload?.contact_name === att.name;
        });
        return {
          name: att.name,
          total: attActivities.length || att.dealsCount,
          open: 0,
          finished: attActivities.length || att.dealsCount,
          overdue: 0,
          averageTime: 0,
        };
      });
      setActivityAttendantStats(actAttStatsArr);

    } catch (err) {
      console.error('Error fetching dashboard chart data:', err);
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados do dashboard');
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, dateFilter?.type, dateFilter?.preset, dateFilter?.customStart?.getTime(), dateFilter?.customEnd?.getTime()]);

  useEffect(() => {
    if (orgId) {
      fetchAll();
    }
  }, [orgId, fetchAll]);

  const formatCurrency = (value: number): string => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const calculateChange = (current: number, previous: number): number => {
    if (previous === 0) return current > 0 ? 100 : 0;
    return ((current - previous) / previous) * 100;
  };

  return {
    loading,
    error,
    // Deals
    dealsKPI,
    sparklineData,
    monthlyDeals,
    attendantDealStats,
    attendantShareData,
    recentDeals,
    // Conversations
    conversationStats,
    conversationsByDate,
    heatmapData,
    responseTimeData,
    startTimeData,
    conversationsByAttendant,
    // Activities
    activitiesByDate,
    activitiesByAttendant,
    activitiesByType,
    activityAttendantStats,
    activityTypeStats,
    // Utils
    formatCurrency,
    calculateChange,
    refetch: fetchAll,
  };
}
