/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// =====================================================
// HOAA-30-06 Gatilho 2: Auto-assignment de novas conversas sem IA
// Compartilhado entre uazapi-webhook e instagram-webhook
// =====================================================

// deno-lint-ignore-file no-explicit-any

/**
 * Tenta auto-atribuir uma conversa recem-criada quando a org nao tem IA ativa.
 *
 * Condicoes para atribuir:
 * 1. wasJustCreated = true (ignora mensagens em conversas existentes)
 * 2. Org nao tem ai_configurations ativa (se tem IA, a IA atende)
 * 3. org.auto_assign_enabled = true
 *
 * Retorna o user_id do atendente atribuido, ou null se nenhum disponivel.
 */
export async function tryAutoAssignNewConversation(
  supabaseAdmin: any,
  orgId: string,
  conversationId: string,
  channelType: string, // 'whatsapp' | 'ig' — valor exato do campo type em channels_crmecoup
  wasJustCreated: boolean
): Promise<string | null> {
  if (!wasJustCreated) return null;

  try {
    // 1. Verifica se org tem IA ativa — se tiver, nao auto-atribui (IA atende)
    const { count: aiCount } = await supabaseAdmin
      .from('ai_configurations_crmecoup')
      .select('*', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .eq('is_active', true);

    if ((aiCount || 0) > 0) {
      console.log(`[auto-assign] org ${orgId} tem IA ativa — nao auto-atribuindo conversa ${conversationId}`);
      return null;
    }

    // 2. Verifica auto_assign_enabled
    const { data: org } = await supabaseAdmin
      .from('organizations_crmecoup')
      .select('auto_assign_enabled')
      .eq('id', orgId)
      .single();

    if (!org?.auto_assign_enabled) {
      console.log(`[auto-assign] auto_assign_enabled=false para org ${orgId} — pulando`);
      return null;
    }

    // 3. Garante is_ai_enabled=false (deve ja estar, mas nao assume)
    await supabaseAdmin
      .from('conversations_crmecoup')
      .update({ is_ai_enabled: false })
      .eq('id', conversationId);

    // 4. Chama assign_next_attendant via RPC
    const { data: assignedUserId, error } = await supabaseAdmin.rpc('assign_next_attendant', {
      p_org_id: orgId,
      p_conversation_id: conversationId,
      p_channel: channelType,
      p_reason: 'new_conversation_no_ai',
    });

    if (error) {
      console.error('[auto-assign] erro ao chamar assign_next_attendant:', error);
      return null;
    }

    if (assignedUserId) {
      console.log(`[auto-assign] conversa ${conversationId} atribuida ao atendente ${assignedUserId} (canal: ${channelType})`);
    } else {
      console.log(`[auto-assign] conversa ${conversationId} sem atendente disponivel — fallback aplicado pela org`);
    }

    return assignedUserId || null;
  } catch (err) {
    console.error('[auto-assign] excecao inesperada:', err);
    return null;
  }
}

/**
 * Envia mensagem de transicao ao contato apos atribuicao bem-sucedida.
 *
 * Template suporta: {{atendente.nome}} e {{atendente.first_name}}
 * Busca nome do atendente via auth.admin.getUserById().
 *
 * Nota: so enviado no gatilho 2 (nova conversa sem IA). No gatilho 1 (handoff IA->humano),
 * a IA ja comunicou ao contato antes de fazer o handoff — evita mensagem duplicada.
 */
export async function sendTransitionMessage(
  supabaseAdmin: any,
  orgId: string,
  conversationId: string,
  channelType: string, // 'whatsapp' | 'ig' | 'whatsapp_cloud'
  attendantUserId: string
): Promise<void> {
  try {
    // 1. Le template da org
    const { data: org } = await supabaseAdmin
      .from('organizations_crmecoup')
      .select('assign_transition_message')
      .eq('id', orgId)
      .single();

    const template: string | undefined = org?.assign_transition_message;
    if (!template) {
      console.log(`[transition-msg] org ${orgId} sem assign_transition_message — pulando`);
      return;
    }

    // 2. Fase 68-05 GESTAO-26: buscar nome em profiles_crmecoup ANTES dos fallbacks
    // NUNCA usar email como fallback (vaza dado pessoal do atendente pro cliente)
    const { data: profile } = await supabaseAdmin
      .from('profiles_crmecoup')
      .select('nome, nome_usuario')
      .eq('user_id', attendantUserId)
      .maybeSingle();

    const { data: { user: attendantUser } } = await supabaseAdmin.auth.admin.getUserById(attendantUserId);
    const fullName: string = profile?.nome
      || profile?.nome_usuario
      || (attendantUser?.user_metadata as any)?.name
      || (attendantUser?.user_metadata as any)?.full_name
      || 'Atendente';
    const firstName: string = fullName.split(' ')[0];

    // 3. Interpola template
    const message = template
      .replace(/\{\{atendente\.nome\}\}/g, fullName)
      .replace(/\{\{atendente\.first_name\}\}/g, firstName);

    // 4. Busca dados da conversa para envio
    const { data: conv } = await supabaseAdmin
      .from('conversations_crmecoup')
      .select('channel_id, contact:contact_id ( phone, instagram_id )')
      .eq('id', conversationId)
      .single();

    if (!conv) {
      console.warn('[transition-msg] conversa nao encontrada:', conversationId);
      return;
    }

    // 5. Envia via funcao correta conforme canal
    if (channelType === 'whatsapp') {
      const phone = (conv.contact as any)?.phone;
      if (!phone) {
        console.warn('[transition-msg] contato sem phone — nao enviando');
        return;
      }

      const { error: sendErr } = await supabaseAdmin.functions.invoke('uazapi-send', {
        body: {
          channel_id: conv.channel_id,
          phone,
          message,
        },
      });

      if (sendErr) {
        console.error('[transition-msg] erro ao enviar via uazapi-send:', sendErr);
      } else {
        console.log(`[transition-msg] mensagem de transicao enviada (whatsapp) para conversa ${conversationId}`);
      }
    } else if (channelType === 'ig') {
      const instagramId = (conv.contact as any)?.instagram_id;
      if (!instagramId) {
        console.warn('[transition-msg] contato sem instagram_id — nao enviando');
        return;
      }

      const { error: sendErr } = await supabaseAdmin.functions.invoke('instagram-send', {
        body: {
          channel_id: conv.channel_id,
          recipient_id: instagramId,
          message,
        },
      });

      if (sendErr) {
        console.error('[transition-msg] erro ao enviar via instagram-send:', sendErr);
      } else {
        console.log(`[transition-msg] mensagem de transicao enviada (ig) para conversa ${conversationId}`);
      }
    } else if (channelType === 'whatsapp_cloud') {
      const phone = (conv.contact as any)?.phone;
      if (!phone) {
        console.warn('[transition-msg] contato sem phone — nao enviando (whatsapp_cloud)');
        return;
      }

      const { error: sendErr } = await supabaseAdmin.functions.invoke('whatsapp-cloud-send', {
        body: {
          channel_id: conv.channel_id,
          to: phone,
          type: 'text',
          body: message,
        },
      });

      if (sendErr) {
        console.error('[transition-msg] erro ao enviar via whatsapp-cloud-send:', sendErr);
      } else {
        console.log(`[transition-msg] mensagem de transicao enviada (whatsapp_cloud) para conversa ${conversationId}`);
      }
    } else if (channelType === 'whatsapp_gupshup') {
      const phoneRaw = (conv.contact as any)?.phone;
      if (!phoneRaw) {
        console.warn('[transition-msg] contato sem phone — nao enviando (whatsapp_gupshup)');
        return;
      }
      // Gupshup espera E.164 sem o + (apenas digitos). Normaliza removendo non-digits.
      const phone = String(phoneRaw).replace(/\D/g, '');

      const { error: sendErr } = await supabaseAdmin.functions.invoke('gupshup-send', {
        body: {
          channel_id: conv.channel_id,
          conversation_id: conversationId,
          to: phone,
          type: 'text',
          body: message,
        },
      });

      if (sendErr) {
        console.error('[transition-msg] erro ao enviar via gupshup-send:', sendErr);
      } else {
        console.log(`[transition-msg] mensagem de transicao enviada (whatsapp_gupshup) para conversa ${conversationId}`);
      }
    } else {
      console.warn(`[transition-msg] canal '${channelType}' nao suportado para envio de transicao`);
    }
  } catch (e) {
    // Nao re-throw: falha na mensagem de transicao nao deve quebrar o fluxo do webhook
    console.error('[transition-msg] excecao:', e);
  }
}
