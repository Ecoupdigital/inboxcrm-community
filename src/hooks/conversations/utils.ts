import { supabase } from '@/integrations/supabase/client';
import { Conversation, LastMessage, DealJoin, MemberJoin } from './types';
import { ConversationFilter, ConversationSort } from '@/components/inbox/ConversationFilters';

const CONVERSATION_SELECT = `
  id,
  org_id,
  contact_id,
  channel_id,
  status,
  assignee_id,
  last_message_at,
  is_read,
  unread_count,
  created_at,
  updated_at,
  priority,
  waiting_since,
  first_reply_at,
  snoozed_until,
  is_ai_enabled,
  handover_reason,
  handed_over_at,
  handed_over_by,
  temporarily_ai_due_to_no_attendant,
  last_message_from,
  last_attendant_message_at,
  first_attendant_message_at,
  outside_hours_replied_at,
  last_inbound_message_at,
  contacts_crmecoup (
    id,
    name,
    email,
    phone,
    instagram_id,
    instagram_username,
    avatar_url,
    avatar_preview_url,
    avatar_cached_at
  ),
  channels_crmecoup (
    id,
    type,
    provider
  )
`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RawConversation = any;

export async function fetchConversations(
  orgId: string,
  currentUserId?: string,
  currentUserName?: string
): Promise<Conversation[]> {
  const { data: conversationsData, error: conversationsError } = await supabase
    .from('conversations_crmecoup')
    .select(CONVERSATION_SELECT)
    .eq('org_id', orgId)
    .is('deleted_at', null)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false });

  if (conversationsError) throw conversationsError;

  return hydrateConversations(conversationsData || [], currentUserId, currentUserName);
}

// Busca UMA conversa direto por id, com a mesma hidratação da lista. Usada quando
// o inbox recebe ?conversation=<id> mas a conversa não está na lista carregada
// (recém-criada, filtrada por aba/filtro ativo, ou corrida com o carregamento).
// Escopada à org ATIVA (igual a fetchConversations): a RLS por membership já bloqueia
// cross-tenant, mas o filtro de org_id evita abrir conversa de outra org do mesmo
// usuário multi-org dentro do contexto visual da org ativa (cross-org-context leak).
export async function fetchConversationById(
  conversationId: string,
  orgId: string,
  currentUserId?: string,
  currentUserName?: string
): Promise<Conversation | null> {
  const { data, error } = await supabase
    .from('conversations_crmecoup')
    .select(CONVERSATION_SELECT)
    .eq('id', conversationId)
    .eq('org_id', orgId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const hydrated = await hydrateConversations([data], currentUserId, currentUserName);
  return hydrated[0] ?? null;
}

async function hydrateConversations(
  conversationsData: RawConversation[],
  currentUserId?: string,
  currentUserName?: string
): Promise<Conversation[]> {
  const conversationIds = (conversationsData || []).map((conv) => conv.id);

  let dealsData: DealJoin[] = [];
  let membersData: MemberJoin[] = [];

  const messagesByConversation = new Map<string, LastMessage>();
  const dealsByConversation = new Map<string, DealJoin>();
  const membersByUserId = new Map<string, MemberJoin>();
  const profilesByUserId = new Map<string, { user_id: string; nome: string | null; nome_usuario: string | null; email: string | null }>();
  // Fase 70-02: contador per-user de não-lidas (vence coluna agregada)
  const unreadByConversation = new Map<string, number>();

  if (conversationIds.length > 0) {
    const assigneeIds = [
      ...new Set(
        (conversationsData || [])
          .map((conv) => conv.assignee_id)
          .filter(Boolean) as string[]
      ),
    ];

    const [messagesResult, dealsResult, membersResult, profilesResult, unreadResult] = await Promise.all([
      // Fase 68-03 INBOX-09: RPC com DISTINCT ON server-side — 1 linha por conversa
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase.rpc as any)('get_conversation_last_messages', { p_conversation_ids: conversationIds }),
      supabase
        .from('deals_crmecoup')
        .select(`
          id,
          title,
          value,
          conversation_id,
          stage_id,
          pipelines_crmecoup(name),
          stages_crmecoup(name)
        `)
        .in('conversation_id', conversationIds),
      (async () => {
        if (assigneeIds.length > 0) {
          const result = await supabase
            .from('memberships_crmecoup')
            .select('user_id, role')
            .in('user_id', assigneeIds);
          if (result.error) throw result.error;
          return (result.data || []) as MemberJoin[];
        }
        return [] as MemberJoin[];
      })(),
      assigneeIds.length > 0
        ? supabase
            .from('profiles_crmecoup')
            .select('user_id, nome, nome_usuario, email')
            .in('user_id', assigneeIds)
        : Promise.resolve({ data: [] as { user_id: string; nome: string | null; nome_usuario: string | null; email: string | null }[], error: null }),
      // Fase 70-02: busca contadores per-user (não-lidas desde last_read_at do usuário atual)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase.rpc as any)('get_unread_counts', { p_conversation_ids: conversationIds }),
    ]);

    if (messagesResult.error) throw messagesResult.error;
    if (dealsResult.error) throw dealsResult.error;
    // Fase 70-02: per-user unread — silenciar erro (não é crítico; fallback para coluna agregada)
    if (!unreadResult.error && Array.isArray(unreadResult.data)) {
      (unreadResult.data as Array<{ conversation_id: string; unread_count: number }>).forEach((row) => {
        unreadByConversation.set(row.conversation_id, row.unread_count);
      });
    }

    dealsData = (dealsResult.data || []) as unknown as DealJoin[];
    membersData = membersResult;

    (profilesResult.data || []).forEach((p) => profilesByUserId.set(p.user_id, p));

    (messagesResult.data as LastMessage[] | null)?.forEach((message) => {
      if (!messagesByConversation.has(message.conversation_id)) {
        messagesByConversation.set(message.conversation_id, message);
      }
    });

    dealsData.forEach((d) => {
      if (d.conversation_id && !dealsByConversation.has(d.conversation_id)) {
        dealsByConversation.set(d.conversation_id, d);
      }
    });

    membersData.forEach((m) => {
      membersByUserId.set(m.user_id, m);
    });
  }

  return (conversationsData || []).map((conversation) => {
    const lastMessage = messagesByConversation.get(conversation.id);
    const deal = dealsByConversation.get(conversation.id);
    const member = membersByUserId.get(conversation.assignee_id ?? '');

    let assignee: Conversation['assignee'] = null;
    if (conversation.assignee_id) {
      const shortId = conversation.assignee_id.slice(0, 8);
      const profile = profilesByUserId.get(conversation.assignee_id);
      let nome = `Usuario ${shortId}`;
      let email = `usuario-${shortId}@empresa.com`;

      if (conversation.assignee_id === currentUserId) {
        nome = currentUserName || 'Voce';
        if (profile?.email) email = profile.email;
      } else if (profile) {
        // Prioridade: nome_usuario > nome (mesmo padrao de useMembers.ts:96-101)
        const profileNome = profile.nome_usuario?.trim() || profile.nome?.trim();
        if (profileNome) nome = profileNome;
        if (profile.email) email = profile.email;
      } else if (member) {
        // Fallback por role quando nao ha profile
        switch (member.role) {
          case 'owner':
            nome = `Proprietario ${shortId}`;
            break;
          case 'admin':
            nome = `Admin ${shortId}`;
            break;
          case 'agent':
            nome = `Agente ${shortId}`;
            break;
          case 'viewer':
            nome = `Viewer ${shortId}`;
            break;
        }
      }

      assignee = {
        id: conversation.assignee_id,
        nome,
        email,
      };
    }

    // Fase 70-02: per-user vence; coluna agregada é fallback
    const perUserUnread = unreadByConversation.get(conversation.id);
    const unreadCount = perUserUnread !== undefined
      ? perUserUnread
      : ((conversation as unknown as { unread_count?: number }).unread_count ?? 0);

    return {
      ...conversation,
      status: conversation.status as 'open' | 'closed' | 'assigned',
      unread_count: unreadCount,
      last_message: lastMessage
        ? {
            id: lastMessage.id,
            body: lastMessage.body,
            direction: lastMessage.direction as 'in' | 'out',
            created_at: lastMessage.created_at,
          }
        : null,
      assignee,
      deal: deal
        ? {
            id: deal.id,
            title: deal.title,
            value: deal.value,
            pipeline_name: deal.pipelines_crmecoup?.name,
            stage_name: deal.stages_crmecoup?.name,
          }
        : null,
    } as Conversation;
  });
}

export function filterAndSortConversations(
  conversations: Conversation[],
  filters?: ConversationFilter,
  sort?: ConversationSort,
  currentUserId?: string
): Conversation[] {
  let filtered = [...conversations];

  if (filters) {
    // Exclude snoozed unless explicitly filtering for snoozed
    if (!filters.status || filters.status !== 'snoozed') {
      filtered = filtered.filter((c) => c.status !== 'snoozed');
    }

    if (filters.status && filters.status !== 'all') {
      filtered = filtered.filter((conv) => conv.status === filters.status);
    }
    if (filters.channel && filters.channel !== 'all') {
      filtered = filtered.filter((conv) => conv.channel_id === filters.channel);
    }
    if (filters.readStatus && filters.readStatus !== 'all') {
      if (filters.readStatus === 'read') {
        filtered = filtered.filter((conv) => conv.is_read === true);
      } else if (filters.readStatus === 'unread') {
        filtered = filtered.filter((conv) => conv.is_read === false);
      }
    }
    if (filters.assignee && filters.assignee !== 'all') {
      if (filters.assignee === 'me') {
        filtered = filtered.filter((conv) => conv.assignee_id === currentUserId);
      } else if (filters.assignee === 'unassigned') {
        filtered = filtered.filter((conv) => !conv.assignee_id);
      } else {
        filtered = filtered.filter((conv) => conv.assignee_id === filters.assignee);
      }
    }
    // Fase 70-03: filtros avancados (client-side defense / compat com views salvas antigas)
    if (filters.waiting === true) {
      filtered = filtered.filter((conv) => conv.waiting_since != null);
    }
    if (filters.priority) {
      filtered = filtered.filter((conv) => conv.priority === filters.priority);
    }
    // tagIds requer dados de contato — sem esses dados no client, pula (RPC ja filtrou)
  }

  if (sort) {
    filtered.sort((a, b) => {
      let aValue: string | number = 0;
      let bValue: string | number = 0;

      switch (sort.field) {
        case 'last_message_at':
          aValue = new Date(a.last_message_at || a.created_at).getTime();
          bValue = new Date(b.last_message_at || b.created_at).getTime();
          break;
        case 'created_at':
          aValue = new Date(a.created_at).getTime();
          bValue = new Date(b.created_at).getTime();
          break;
        case 'contact_name':
          aValue = a.contacts_crmecoup?.name || '';
          bValue = b.contacts_crmecoup?.name || '';
          break;
        case 'status': {
          const statusOrder: Record<string, number> = { open: 0, assigned: 1, closed: 2 };
          aValue = statusOrder[a.status] ?? 3;
          bValue = statusOrder[b.status] ?? 3;
          break;
        }
        default:
          return 0;
      }

      if (sort.direction === 'asc') {
        return aValue > bValue ? 1 : aValue < bValue ? -1 : 0;
      } else {
        return aValue < bValue ? 1 : aValue > bValue ? -1 : 0;
      }
    });
  }

  return filtered;
}

export function calculateConversationCounts(conversations: Conversation[], currentUserId?: string) {
  const total = conversations.length;
  const open = conversations.filter((c) => c.status === 'open').length;
  const assigned = conversations.filter((c) => c.status === 'assigned').length;
  const closed = conversations.filter((c) => c.status === 'closed').length;
  const snoozed = conversations.filter((c) => c.status === 'snoozed').length;
  // Fase 70-02: usar unread_count numérico; fallback para is_read booleano
  const unread = conversations.filter((c) => (c.unread_count ?? 0) > 0 || c.is_read === false).length;
  const unassigned = conversations.filter(
    (c) => !c.assignee_id && c.status !== 'closed'
  ).length;
  const myAssigned = currentUserId ? conversations.filter((c) => c.assignee_id === currentUserId).length : 0;

  return { total, open, assigned, closed, snoozed, unread, unassigned, myAssigned };
}
