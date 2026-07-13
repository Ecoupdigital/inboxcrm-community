// Fase 76-05 (disparo): processa mensagens agendadas vencidas e envia.
// ENVIO REAL — gated por feature flag `scheduled_send` por org (default OFF). Flag OFF =
// mensagem fica pending (NÃO envia). Chamado por pg_cron (verifyJWTOrCron) 1x/min.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { verifyJWTOrCron } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors } from '../_shared/cors.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    const auth = await verifyJWTOrCron(req)
    if (auth.error || !auth.supabaseAdmin) return new Response(JSON.stringify({ success: false, error: auth.error }), { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } })
    const supabase = auth.supabaseAdmin

    const nowIso = new Date().toISOString()
    // mensagens vencidas, ainda pending
    const { data: due, error: dueErr } = await supabase
      .from('scheduled_messages_crmecoup')
      .select('id, org_id, conversation_id, contact_id, body, media_url')
      .eq('status', 'pending')
      .lte('scheduled_for', nowIso)
      .limit(50)
    if (dueErr) throw dueErr

    const flagCache = new Map<string, boolean>()
    const result = { processed: 0, sent: 0, skipped_flag_off: 0, failed: 0 }

    // BUG-05 (auditoria fatia2): pré-resolve canais e telefones em 2 queries
    // batched (.in()) em vez de 2 queries POR mensagem (N+1). Resolução idêntica;
    // o loop de ENVIO abaixo fica intacto.
    const dueList = due || []
    const convIds = [...new Set(dueList.map((m) => m.conversation_id).filter(Boolean) as string[])]
    const convMap = new Map<string, { channel_id: string | null; contact_id: string | null }>()
    if (convIds.length > 0) {
      const { data: convs } = await supabase
        .from('conversations_crmecoup')
        .select('id, channel_id, contact_id')
        .in('id', convIds)
      for (const c of convs || []) convMap.set(c.id, { channel_id: c.channel_id ?? null, contact_id: c.contact_id ?? null })
    }
    // contactId efetivo por msg = msg.contact_id ?? conv.contact_id (espelha a lógica original)
    const resolveContactId = (m: { contact_id: string | null; conversation_id: string | null }): string | null =>
      m.contact_id ?? (m.conversation_id ? convMap.get(m.conversation_id)?.contact_id ?? null : null)
    const contactIds = [...new Set(dueList.map(resolveContactId).filter(Boolean) as string[])]
    const phoneMap = new Map<string, string | null>()
    if (contactIds.length > 0) {
      const { data: contacts } = await supabase
        .from('contacts_crmecoup')
        .select('id, phone')
        .in('id', contactIds)
      for (const ct of contacts || []) phoneMap.set(ct.id, ct.phone ?? null)
    }

    for (const msg of dueList) {
      result.processed++
      // 1) flag da org (cache)
      let enabled = flagCache.get(msg.org_id)
      if (enabled === undefined) {
        const { data: org } = await supabase.from('organizations_crmecoup').select('feature_flags').eq('id', msg.org_id).single()
        const v = org?.feature_flags?.scheduled_send
        enabled = v === true || v === 'true'
        flagCache.set(msg.org_id, enabled)
      }
      if (!enabled) { result.skipped_flag_off++; continue } // flag OFF: deixa pending, NÃO envia

      // 2) resolver canal + telefone (pré-batched acima, BUG-05)
      let channelId: string | null = null
      let contactId: string | null = msg.contact_id
      if (msg.conversation_id) {
        const conv = convMap.get(msg.conversation_id)
        channelId = conv?.channel_id ?? null
        contactId = contactId ?? conv?.contact_id ?? null
      }
      let phone: string | null = null
      if (contactId) {
        phone = phoneMap.get(contactId) ?? null
      }

      const fail = async (reason: string) => {
        await supabase.from('scheduled_messages_crmecoup').update({ status: 'failed', error_message: reason }).eq('id', msg.id)
        result.failed++
      }
      if (!channelId || !phone) { await fail('canal ou telefone não resolvido'); continue }

      // 3) CLAIM ATÔMICO: reivindica a msg só se ainda 'pending'. O cron roda a cada
      // minuto; sem o guard `status='pending'`, duas runs sobrepostas (run lenta + próximo
      // tick) pegavam a MESMA msg no SELECT e AMBAS enviavam → mensagem agendada enviada 2x.
      // Com o guard, o 2º claim afeta 0 linhas (já 'processing') → pula sem reenviar.
      const { data: claimed } = await supabase
        .from('scheduled_messages_crmecoup')
        .update({ status: 'processing', started_at: nowIso })
        .eq('id', msg.id)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle()
      if (!claimed) {
        console.log(`scheduled msg ${msg.id} já reivindicada por outra run — pulando (evita double-send)`)
        continue
      }
      try {
        const { data: sendRes, error: sendErr } = await supabase.functions.invoke('uazapi-send', {
          body: { channel_id: channelId, phone, message: msg.body, media_url: msg.media_url || undefined },
        })
        if (sendErr || sendRes?.error) {
          await fail(sendErr?.message || sendRes?.error || 'falha no envio')
        } else {
          await supabase.from('scheduled_messages_crmecoup').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', msg.id)
          result.sent++
        }
      } catch (e) {
        await fail((e as Error).message)
      }
    }

    return new Response(JSON.stringify({ success: true, ...result }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('Error processing scheduled messages:', error)
    return new Response(JSON.stringify({ success: false, error: sanitizeError(error) }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
  }
})
