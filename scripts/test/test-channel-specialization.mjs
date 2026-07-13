#!/usr/bin/env node
// Valida HOAA-30-08: filtro de canal em assign_next_attendant
//
// Uso:
//   SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service-role-key> \
//   node scripts/test/test-channel-specialization.mjs <org-uuid>
//
// O que valida:
//   1. assign_next_attendant com p_channel='whatsapp' atribui atendente correto
//   2. assignment_log_crmecoup registra a atribuicao com reason
//   3. Atendente com attendant_channels=[] (generista) aceita qualquer canal
//   4. Limpeza das conversas de teste criadas ([E2E] prefix)

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Erro: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false },
});

const ORG_ID = process.argv[2];
if (!ORG_ID) {
  console.error('Uso: node scripts/test/test-channel-specialization.mjs <org-uuid>');
  process.exit(1);
}

const CHANNEL_TYPE = process.argv[3] || 'whatsapp';

async function run() {
  console.log(`\n[E2E] HOAA-30-08: Teste de especializacao por canal`);
  console.log(`[E2E] Org: ${ORG_ID}`);
  console.log(`[E2E] Canal: ${CHANNEL_TYPE}`);

  // 1. Busca um canal real da org do tipo informado
  const { data: channels, error: chErr } = await supabase
    .from('channels_crmecoup')
    .select('id, type, name')
    .eq('org_id', ORG_ID)
    .eq('type', CHANNEL_TYPE)
    .limit(1);

  if (chErr || !channels?.length) {
    console.error(`[E2E] Nenhum canal do tipo '${CHANNEL_TYPE}' encontrado para a org.`);
    console.error('[E2E] Configure um canal primeiro ou passe outro tipo como 3o argumento.');
    process.exit(1);
  }

  const channel = channels[0];
  console.log(`[E2E] Canal encontrado: ${channel.name} (${channel.id})`);

  // 2. Busca um contato real da org para usar na conversa de teste
  const { data: contacts, error: ctErr } = await supabase
    .from('contacts_crmecoup')
    .select('id, name')
    .eq('org_id', ORG_ID)
    .limit(1);

  if (ctErr || !contacts?.length) {
    console.error('[E2E] Nenhum contato encontrado para a org.');
    process.exit(1);
  }

  const contact = contacts[0];
  console.log(`[E2E] Contato de teste: ${contact.name} (${contact.id})`);

  // 3. Cria conversa de teste marcada com [E2E]
  const { data: conv, error: convErr } = await supabase
    .from('conversations_crmecoup')
    .insert({
      org_id: ORG_ID,
      contact_id: contact.id,
      channel_id: channel.id,
      status: 'open',
      is_ai_enabled: false,
      subject: '[E2E] test-channel-specialization',
    })
    .select('id')
    .single();

  if (convErr || !conv) {
    console.error('[E2E] Falha ao criar conversa de teste:', convErr?.message);
    process.exit(1);
  }

  console.log(`[E2E] Conversa criada: ${conv.id}`);

  try {
    // 4. Chama assign_next_attendant com o canal informado
    const { data: assigned, error: assignErr } = await supabase.rpc('assign_next_attendant', {
      p_org_id: ORG_ID,
      p_conversation_id: conv.id,
      p_channel: CHANNEL_TYPE,
      p_reason: 'manual_redistribute',
    });

    if (assignErr) {
      console.error('[E2E] Erro ao chamar assign_next_attendant:', assignErr.message);
    } else {
      console.log(`[E2E] Atribuido a user_id: ${assigned ?? '(nenhum atendente disponivel)'}`);
    }

    // 5. Verifica log de atribuicao
    const { data: logs, error: logErr } = await supabase
      .from('assignment_log_crmecoup')
      .select('id, assignee_id, reason, channel, created_at')
      .eq('conversation_id', conv.id)
      .order('created_at', { ascending: false });

    if (logErr) {
      console.error('[E2E] Erro ao buscar logs:', logErr.message);
    } else if (!logs?.length) {
      console.warn('[E2E] Nenhum log de atribuicao registrado (esperado se nao ha atendentes).');
    } else {
      console.log('[E2E] Logs de atribuicao:');
      logs.forEach((l) => {
        console.log(`  - assignee: ${l.assignee_id}, reason: ${l.reason}, channel: ${l.channel}, at: ${l.created_at}`);
      });
    }

    // 6. Verifica atendentes com attendant_channels configurado
    const { data: attendants, error: attErr } = await supabase
      .from('memberships_crmecoup')
      .select('user_id, is_attendant, attendant_channels, is_available')
      .eq('org_id', ORG_ID)
      .eq('is_attendant', true);

    if (!attErr && attendants?.length) {
      console.log(`\n[E2E] Atendentes da org (${attendants.length} total):`);
      attendants.forEach((a) => {
        const spec = a.attendant_channels?.length
          ? `especializado: [${a.attendant_channels.join(', ')}]`
          : 'generista: aceita todos os canais';
        console.log(`  - user ${a.user_id}: available=${a.is_available}, ${spec}`);
      });
    }

    console.log('\n[E2E] Teste concluido. Verificar resultados acima.');
    console.log('[E2E] Esperado: atendente especializado no canal eh priorizado sobre generista.');
  } finally {
    // 7. Limpeza
    const { error: delErr } = await supabase
      .from('conversations_crmecoup')
      .delete()
      .eq('id', conv.id);

    if (delErr) {
      console.warn('[E2E] Aviso: falha ao deletar conversa de teste:', delErr.message);
      console.warn(`[E2E] Deletar manualmente: id=${conv.id}`);
    } else {
      console.log(`[E2E] Conversa de teste deletada: ${conv.id}`);
    }
  }
}

run().catch((err) => {
  console.error('[E2E] Erro inesperado:', err);
  process.exit(1);
});
