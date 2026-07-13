export interface Conversation {
  id: string;
  contact_id: string;
  channel_id: string | null;
  status: 'open' | 'closed' | 'assigned' | 'pending' | 'resolved' | 'snoozed';
  assignee_id?: string | null;
  last_message_at?: string;
  is_read?: boolean;
  unread_count?: number;
  created_at: string;
  updated_at: string;
  org_id: string;
  // Fase 12: rich status
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  waiting_since?: string | null;
  first_reply_at?: string | null;
  snoozed_until?: string | null;

  // HOAA-30: handover + auto-assignment state
  is_ai_enabled?: boolean | null;
  handover_reason?: string | null;
  handed_over_at?: string | null;
  handed_over_by?: string | null;
  temporarily_ai_due_to_no_attendant?: boolean | null;
  last_message_from?: 'contact' | 'attendant' | 'ai' | 'system' | null;
  last_attendant_message_at?: string | null;
  first_attendant_message_at?: string | null;
  outside_hours_replied_at?: string | null;
  contacts_crmecoup?: {
    id: string;
    name?: string;
    email?: string;
    phone?: string;
    instagram_id?: string;
    instagram_username?: string;
    avatar_url?: string;
    avatar_preview_url?: string;
    avatar_cached_at?: string;
  };
  last_inbound_message_at?: string | null;
  channels_crmecoup?: {
    id: string;
    type: string;
    provider: string;
  };
  assignee?: {
    id: string;
    nome?: string;
    email?: string;
  } | null;
  last_message?: {
    id: string;
    body: string;
    direction: 'in' | 'out';
    created_at: string;
  } | null;
  deal?: {
    id: string;
    title: string;
    value?: number;
    pipeline_name?: string;
    stage_name?: string;
  } | null;
}

export type LastMessage = {
  id: string;
  body: string;
  direction: string;
  created_at: string;
  conversation_id: string;
};

export type DealJoin = {
  id: string;
  title: string;
  value?: number;
  conversation_id: string;
  stage_id?: string;
  pipelines_crmecoup?: { name?: string };
  stages_crmecoup?: { name?: string };
};

export type MemberJoin = { user_id: string; role: string };
