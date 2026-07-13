/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// supabase/functions/_shared/conversation-helpers.ts
// deno-lint-ignore-file no-explicit-any

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
// Fase 104-06a: findOrCreateContact passa a normalizar com a fonte única corrigida
// (não injeta mais 9º dígito nem prepende 55 cego em internacional); a ponte de
// lookup abaixo preserva dedup com contatos gravados na forma legada.
import { normalizePhoneNumber, getPhoneVariations } from './phone.ts';

/**
 * Normaliza E.164 BR: remove non-digits, garante 13 digitos (55 + DDD + 9 + 8 digitos).
 *
 * LEGADA (Fase 104-06a): 55-prepend cego + injeta 9º dígito sempre que faltar. NÃO usar
 * em código novo — usar `normalizePhoneNumber`/`getPhoneVariations` de `./phone.ts`. Usos
 * remanescentes legítimos são só os formatos de `conversation_key` que já dependem deste
 * comportamento byte a byte (`wacl_<phone>_<id>` no whatsapp-cloud-webhook, `gupshup:<channel>:<phone>`
 * no gupshup-webhook) — migrar essas chaves exige estratégia de dupla chave, fora da Fase 104.
 */
export function normalizePhoneNumberBR(input: string | null | undefined): string {
  if (!input) return '';
  const digits = String(input).replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits.startsWith('55') ? digits : `55${digits}`;
  if (normalized.length === 12) {
    const ddd = normalized.substring(2, 4);
    const rest = normalized.substring(4);
    normalized = `55${ddd}9${rest}`;
  }
  return normalized;
}

export async function findOrCreateContact(
  admin: SupabaseClient,
  orgId: string,
  phone: string,
  profileName?: string | null,
): Promise<{ contact: any; wasCreated: boolean }> {
  const normalizedPhone = normalizePhoneNumber(phone);
  if (!normalizedPhone) throw new Error('Cannot find/create contact without phone');

  // Ponte legada de dedup: além das variações da forma corrigida, casa também o que a
  // normalização antiga (55 cego + 9º injetado) teria gravado — contatos criados antes
  // desta fase continuam encontráveis pelo mesmo lookup.
  const legacy = normalizePhoneNumberBR(phone);
  const lookup = [...new Set([
    ...getPhoneVariations(normalizedPhone),
    ...(legacy ? [legacy, legacy.substring(2)] : []),
  ])].filter(Boolean);

  // 1) Busca existente (caminho rapido)
  const { data: existing, error: findErr } = await admin
    .from('contacts_crmecoup')
    .select('*')
    .eq('org_id', orgId)
    .in('phone', lookup)
    .limit(1)
    .maybeSingle();
  if (findErr) throw findErr;
  if (existing) return { contact: existing, wasCreated: false };

  // 2) INSERT — pode race com webhook paralelo (UNIQUE(org_id,phone) via migration 20260416200000)
  const { data: created, error: createErr } = await admin
    .from('contacts_crmecoup')
    .insert({ org_id: orgId, phone: normalizedPhone, name: profileName || `+${normalizedPhone}` })
    .select()
    .maybeSingle();

  // 3) Race protection: 23505 unique violation -> outro request criou primeiro, re-SELECT
  if (createErr) {
    if ((createErr as { code?: string }).code === '23505') {
      console.warn(
        `[findOrCreateContact] ⚠️ race lost on UNIQUE(org_id,phone) — re-SELECT phone=${normalizedPhone}`,
      );
      const { data: raced, error: raceFindErr } = await admin
        .from('contacts_crmecoup')
        .select('*')
        .eq('org_id', orgId)
        .in('phone', lookup)
        .limit(1)
        .maybeSingle();
      if (raceFindErr) throw raceFindErr;
      if (!raced) {
        // Defesa: 23505 mas re-SELECT vazio = impossivel teoricamente. Re-throw original.
        throw createErr;
      }
      return { contact: raced, wasCreated: false };
    }
    throw createErr;
  }

  if (!created) {
    // maybeSingle pode retornar null sem erro em casos raros — re-SELECT
    const { data: refetched } = await admin
      .from('contacts_crmecoup')
      .select('*')
      .eq('org_id', orgId)
      .eq('phone', normalizedPhone)
      .maybeSingle();
    if (refetched) return { contact: refetched, wasCreated: false };
    throw new Error('findOrCreateContact: insert returned null without error');
  }

  return { contact: created, wasCreated: true };
}

export async function findOrCreateConversation(
  admin: SupabaseClient,
  orgId: string,
  channelId: string,
  contactId: string,
  conversationKey?: string,
): Promise<{ conversation: any; wasCreated: boolean }> {
  // 1) Busca existente (caminho rapido) — respeita .neq('status','resolved')
  //    pra permitir nova conversa apos resolucao.
  const { data: existing, error: findErr } = await admin
    .from('conversations_crmecoup')
    .select('*')
    .eq('org_id', orgId)
    .eq('channel_id', channelId)
    .eq('contact_id', contactId)
    .neq('status', 'resolved')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (findErr) throw findErr;
  if (existing) return { conversation: existing, wasCreated: false };

  // 2) INSERT — pode race com webhook paralelo. Conversations tem 2 UNIQUEs:
  //    - unique_conversation_contact_channel (contact_id, channel_id, org_id)
  //    - idx_conversations_key_org_unique (org_id, conversation_key) WHERE NOT NULL
  //    Ambos podem disparar 23505 em race.
  const { data: created, error: createErr } = await admin
    .from('conversations_crmecoup')
    .insert({
      org_id: orgId,
      channel_id: channelId,
      contact_id: contactId,
      conversation_key: conversationKey || null,
      platform: 'whatsapp',
      status: 'open',
      last_message_at: new Date().toISOString(),
    })
    .select()
    .maybeSingle();

  // 3) Race protection: 23505 -> outro webhook paralelo criou primeiro, re-SELECT
  //    NAO filtra por .neq('status','resolved') pois a conversa pode ter sido
  //    criada-e-imediatamente-resolvida pelo outro webhook (raro mas possivel);
  //    nesse caso retornar a conversa existente (caller decide o que fazer).
  if (createErr) {
    if ((createErr as { code?: string }).code === '23505') {
      console.warn(
        `[findOrCreateConversation] ⚠️ race lost on UNIQUE — re-SELECT contact_id=${contactId} channel_id=${channelId}`,
      );
      const { data: raced, error: raceFindErr } = await admin
        .from('conversations_crmecoup')
        .select('*')
        .eq('org_id', orgId)
        .eq('channel_id', channelId)
        .eq('contact_id', contactId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (raceFindErr) throw raceFindErr;
      if (!raced) {
        // Defesa: 23505 mas re-SELECT vazio = impossivel teoricamente. Re-throw.
        throw createErr;
      }
      return { conversation: raced, wasCreated: false };
    }
    throw createErr;
  }

  if (!created) {
    // maybeSingle pode retornar null sem erro em casos raros — re-SELECT
    const { data: refetched } = await admin
      .from('conversations_crmecoup')
      .select('*')
      .eq('org_id', orgId)
      .eq('channel_id', channelId)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (refetched) return { conversation: refetched, wasCreated: false };
    throw new Error('findOrCreateConversation: insert returned null without error');
  }

  return { conversation: created, wasCreated: true };
}
