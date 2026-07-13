/* eslint-disable @typescript-eslint/no-explicit-any -- tipos dinamicos (config de automacao/IA, payloads, supabase); ver convencao do projeto */
import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';

// =====================================================
// Tipo "Activity" original (feed de eventos — legado)
// =====================================================
export interface Activity {
  id: string;
  org_id: string;
  type: 'conversation' | 'deal' | 'contact' | 'automation' | 'campaign' | 'message';
  payload_json: {
    title?: string;
    description?: string;
    contact_name?: string;
    contact_id?: string;
    deal_id?: string;
    deal_title?: string;
    conversation_id?: string;
    stage_name?: string;
    pipeline_name?: string;
    [key: string]: any;
  };
  created_at: string;
}

// =====================================================
// Tipo "ActivityRecord" (Fase 27 — call/meeting/note/task)
// Tabela `crm_activities_crmecoup` criada pelo plano 27-04 (não confundir com `activities_crmecoup` legacy feed)
// =====================================================
export type ActivityRecordType = 'call' | 'meeting' | 'note' | 'task';
export type ActivityRecordStatus = 'pending' | 'completed' | 'cancelled';

export interface ActivityRecord {
  id: string;
  org_id: string;
  type: ActivityRecordType;
  title: string;
  description?: string | null;
  due_at?: string | null;
  completed_at?: string | null;
  status: ActivityRecordStatus;
  assignee_id?: string | null;
  contact_id?: string | null;
  deal_id?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateActivityInput {
  type: ActivityRecordType;
  title: string;
  description?: string | null;
  due_at?: string | null;
  assignee_id?: string | null;
  contact_id?: string | null;
  deal_id?: string | null;
}

export interface ActivityFilters {
  type?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
}

export function useActivities(filters?: ActivityFilters) {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  // ISOLAMENTO MULTI-TENANT: a RLS de activities_crmecoup usa
  // user_has_org_access(auth.uid(), org_id), que é TRUE para super_admin/usuário
  // multi-org em VÁRIAS orgs — sem o .eq('org_id') abaixo o feed misturava
  // atividades de outras organizações (achado no smoke de empty-state). Filtra pela
  // org ATUAL e recarrega ao trocar de org.
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  useEffect(() => {
    if (user?.id && orgId) {
      fetchActivities();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, orgId, filters?.type, filters?.dateFrom, filters?.dateTo, filters?.search]);

  const fetchActivities = async () => {
    if (!orgId) {
      setActivities([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);

      let query = supabase
        .from('activities_crmecoup')
        .select('*')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false });

      if (filters?.type && filters.type !== 'all') {
        query = query.eq('type', filters.type);
      }

      if (filters?.dateFrom) {
        query = query.gte('created_at', filters.dateFrom.toISOString());
      }

      if (filters?.dateTo) {
        query = query.lte('created_at', filters.dateTo.toISOString());
      }

      const { data, error } = await query;

      if (error) throw error;

      let filteredData = data || [];
      if (filters?.search) {
        const searchLower = filters.search.toLowerCase();
        filteredData = filteredData.filter(activity => {
          const payload = (activity.payload_json || {}) as {
            title?: string; description?: string; contact_name?: string; deal_title?: string;
          };
          return (
            activity.type.toLowerCase().includes(searchLower) ||
            payload.title?.toLowerCase().includes(searchLower) ||
            payload.description?.toLowerCase().includes(searchLower) ||
            payload.contact_name?.toLowerCase().includes(searchLower) ||
            payload.deal_title?.toLowerCase().includes(searchLower)
          );
        });
      }

      setActivities(filteredData as unknown as Activity[]);
    } catch (err) {
      console.error('Error fetching activities:', err);
      setError(err instanceof Error ? err.message : 'Error fetching activities');
    } finally {
      setLoading(false);
    }
  };

  return {
    activities,
    loading,
    error,
    fetchActivities,
  };
}

// =====================================================
// useInfiniteActivities - paginado (Fase 66)
// =====================================================

export const ACTIVITIES_PAGE_SIZE = 50;

export function useInfiniteActivities(filters?: ActivityFilters) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  return useInfiniteQuery({
    queryKey: ['activities-feed', orgId, filters?.type, filters?.dateFrom?.toISOString(), filters?.dateTo?.toISOString()],
    enabled: !!orgId,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      let query = supabase
        .from('activities_crmecoup')
        .select('*', { count: 'exact' })
        .eq('org_id', orgId!) // ISOLAMENTO: RLS é permissiva p/ super_admin/multi-org; filtra pela org atual
        .order('created_at', { ascending: false })
        .range(pageParam as number, (pageParam as number) + ACTIVITIES_PAGE_SIZE - 1);
      if (filters?.type && filters.type !== 'all') query = query.eq('type', filters.type);
      if (filters?.dateFrom) query = query.gte('created_at', filters.dateFrom.toISOString());
      if (filters?.dateTo) query = query.lte('created_at', filters.dateTo.toISOString());
      const { data, error, count } = await query;
      if (error) throw error;
      return { rows: (data ?? []) as Activity[], count: count ?? 0, offset: pageParam as number };
    },
    getNextPageParam: (last) =>
      (last.rows.length === ACTIVITIES_PAGE_SIZE ? last.offset + ACTIVITIES_PAGE_SIZE : undefined),
  });
}

// =====================================================
// React Query hooks para crm_activities_crmecoup (Fase 27)
// =====================================================

const ACTIVITIES_TABLE = 'crm_activities_crmecoup';

// =====================================================
// Visão consolidada de Tarefas (ECO-121)
// As tarefas (crm_activities_crmecoup) ficavam visíveis só dentro da ficha do
// contato e do card da negociação. Esta query lista TODAS as tarefas da org num
// lugar só, com filtros por status/atraso, atendente, origem e período. Como
// filtra direto pela tabela por org_id, cobre toda atividade independente do
// espelho bidirecional (ECO-116).
// =====================================================

export type ActivityOrigin = 'all' | 'contact' | 'deal' | 'none';

export interface OrgActivityFilters {
  status?: 'all' | ActivityRecordStatus | 'overdue';
  type?: 'all' | ActivityRecordType;
  assigneeId?: string; // user_id, 'all' ou 'none' (sem responsável)
  origin?: ActivityOrigin;
  dueFrom?: Date;
  dueTo?: Date;
  search?: string;
}

export interface OrgActivityRecord extends ActivityRecord {
  contact?: { name: string | null } | null;
  deal?: { title: string | null } | null;
}

export function useOrgActivities(filters?: OrgActivityFilters) {
  const { currentOrganization } = useOrganizationContext();
  const orgId = currentOrganization?.id;

  return useQuery({
    enabled: !!orgId,
    queryKey: [
      'org-activities',
      orgId,
      filters?.status ?? 'all',
      filters?.type ?? 'all',
      filters?.assigneeId ?? 'all',
      filters?.origin ?? 'all',
      filters?.dueFrom?.toISOString() ?? null,
      filters?.dueTo?.toISOString() ?? null,
    ],
    queryFn: async () => {
      // ISOLAMENTO: a RLS é permissiva p/ super_admin/multi-org; filtra pela org atual.
      let query = (supabase as any)
        .from(ACTIVITIES_TABLE)
        .select('*, contact:contacts_crmecoup(name), deal:deals_crmecoup(title)')
        .eq('org_id', orgId);

      const status = filters?.status ?? 'all';
      if (status === 'overdue') {
        // Atrasada = pendente com vencimento já passado.
        query = query
          .eq('status', 'pending')
          .not('due_at', 'is', null)
          .lt('due_at', new Date().toISOString());
      } else if (status !== 'all') {
        query = query.eq('status', status);
      }

      if (filters?.type && filters.type !== 'all') {
        query = query.eq('type', filters.type);
      }

      if (filters?.assigneeId && filters.assigneeId !== 'all') {
        query = filters.assigneeId === 'none'
          ? query.is('assignee_id', null)
          : query.eq('assignee_id', filters.assigneeId);
      }

      // Origem: tarefa de negociação herda contact_id (ECO-116), então deal_id é o
      // discriminador. Contato puro = sem deal_id; avulsa = sem contato e sem deal.
      if (filters?.origin === 'deal') {
        query = query.not('deal_id', 'is', null);
      } else if (filters?.origin === 'contact') {
        query = query.is('deal_id', null).not('contact_id', 'is', null);
      } else if (filters?.origin === 'none') {
        query = query.is('deal_id', null).is('contact_id', null);
      }

      if (filters?.dueFrom) query = query.gte('due_at', filters.dueFrom.toISOString());
      if (filters?.dueTo) {
        // Inclui o dia inteiro do "vence até" (o date picker entrega meia-noite).
        const end = new Date(filters.dueTo);
        end.setHours(23, 59, 59, 999);
        query = query.lte('due_at', end.toISOString());
      }

      // Vencimento mais próximo primeiro (atrasadas no topo); sem data vai pro fim.
      query = query
        .order('due_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });

      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as OrgActivityRecord[];
    },
  });
}

export function useContactActivities(contactId?: string | null) {
  return useQuery({
    enabled: !!contactId,
    queryKey: ['activities', 'contact', contactId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from(ACTIVITIES_TABLE)
        .select('*')
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as ActivityRecord[];
    },
  });
}

export function useDealActivities(dealId?: string | null, contactId?: string | null) {
  return useQuery({
    enabled: !!dealId,
    queryKey: ['activities', 'deal', dealId, contactId ?? null],
    queryFn: async () => {
      // Espelho bidirecional (ECO-116): a negociação mostra as atividades do
      // próprio deal E as atividades soltas do contato (criadas na ficha do
      // contato, que ficam com deal_id null porque um contato pode ter vários
      // deals). Sem o contact_id no OR, follow-ups criados no contato sumiam
      // da negociação ("sem atividades" no card do pipeline).
      let query = (supabase as any).from(ACTIVITIES_TABLE).select('*');
      query = contactId
        ? query.or(`deal_id.eq.${dealId},contact_id.eq.${contactId}`)
        : query.eq('deal_id', dealId);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as ActivityRecord[];
    },
  });
}

function invalidateActivityScopes(qc: ReturnType<typeof useQueryClient>, rec?: Partial<ActivityRecord> | null) {
  // Visão consolidada de Tarefas (ECO-121 + ECO-161): a aba Gestão > Tarefas lê
  // ['org-activities', orgId, ...filtros]. Sem invalidar aqui, concluir/remover/criar
  // uma tarefa (inclusive avulsa, sem contact_id/deal_id) não atualizava a lista nem o
  // contador de pendentes sem F5 (ECO-159): a mutation só invalidava os escopos de
  // contato/negociação. Predicate pega qualquer combinação de filtro em cache
  // (status/tipo/atendente/origem/período).
  qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'org-activities' });

  if (rec?.contact_id) qc.invalidateQueries({ queryKey: ['activities', 'contact', rec.contact_id] });
  if (rec?.deal_id) qc.invalidateQueries({ queryKey: ['activities', 'deal', rec.deal_id] });
  // Espelho bidirecional (ECO-116): a query do deal é ['activities','deal',dealId,contactId].
  // Uma atividade do contato (mesmo sem deal_id) aparece em TODOS os deals daquele
  // contato, então invalida qualquer deal-scope que espelhe este contact_id.
  if (rec?.contact_id) {
    qc.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === 'activities' &&
        q.queryKey[1] === 'deal' &&
        q.queryKey[3] === rec.contact_id,
    });
  }
}

export function useCreateActivity() {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganizationContext();
  const { user } = useAuth();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (input: CreateActivityInput) => {
      const orgId = currentOrganization?.id;
      if (!orgId) throw new Error('Organização não encontrada');

      // Espelho bidirecional (ECO-116): quando a atividade nasce na negociação
      // (deal_id setado, contact_id vazio), herda o contato do deal para também
      // aparecer na ficha do contato. O sentido contato->deal é resolvido na
      // leitura (useDealActivities) porque um contato pode ter vários deals.
      let contactId = input.contact_id ?? null;
      if (!contactId && input.deal_id) {
        const { data: dealRow } = await (supabase as any)
          .from('deals_crmecoup')
          .select('contact_id')
          .eq('id', input.deal_id)
          .single();
        contactId = dealRow?.contact_id ?? null;
      }

      const payload = {
        org_id: orgId,
        type: input.type,
        title: input.title,
        description: input.description ?? null,
        due_at: input.due_at ?? null,
        status: 'pending' as ActivityRecordStatus,
        assignee_id: input.assignee_id ?? null,
        contact_id: contactId,
        deal_id: input.deal_id ?? null,
        created_by: user?.id ?? null,
      };
      const { data, error } = await (supabase as any)
        .from(ACTIVITIES_TABLE)
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return data as ActivityRecord;
    },
    onSuccess: (rec) => {
      invalidateActivityScopes(queryClient, rec);
      toast({ title: 'Atividade criada', description: rec.title });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao criar atividade',
        description: err?.message ?? 'Erro desconhecido',
        variant: 'destructive',
      });
    },
  });
}

export function useCompleteActivity() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (activityId: string) => {
      const { data, error } = await (supabase as any)
        .from(ACTIVITIES_TABLE)
        .update({
          status: 'completed' as ActivityRecordStatus,
          completed_at: new Date().toISOString(),
        })
        .eq('id', activityId)
        .select()
        .single();
      if (error) throw error;
      return data as ActivityRecord;
    },
    onSuccess: (rec) => {
      invalidateActivityScopes(queryClient, rec);
      toast({ title: 'Atividade concluída' });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao concluir atividade',
        description: err?.message ?? 'Erro desconhecido',
        variant: 'destructive',
      });
    },
  });
}

export function useDeleteActivity() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (activity: { id: string; contact_id?: string | null; deal_id?: string | null }) => {
      const { error } = await (supabase as any)
        .from(ACTIVITIES_TABLE)
        .delete()
        .eq('id', activity.id);
      if (error) throw error;
      return activity;
    },
    onSuccess: (rec) => {
      invalidateActivityScopes(queryClient, rec);
      toast({ title: 'Atividade removida' });
    },
    onError: (err: any) => {
      toast({
        title: 'Erro ao remover atividade',
        description: err?.message ?? 'Erro desconhecido',
        variant: 'destructive',
      });
    },
  });
}
