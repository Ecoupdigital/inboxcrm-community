/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts'
import { createRateLimiter, getOrgKey, tooManyRequestsResponse } from '../_shared/rate-limiter.ts'
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts'
import { escapeIlike } from '../_shared/escape-ilike.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { stripHtmlTags, sanitizeObject } from '../_shared/sanitize-html.ts'
import { ToolError, categorizeError, TOOL_ERROR_CODES } from '../_shared/tool-errors.ts'
// AI-03 (Fase 100-03): envio de HSM real via Cloud oficial (mirror automation-executor:1770-2016)
import { parseTemplateParams, missingParams, buildSendComponents } from '../_shared/wacl-template-send.ts'
// Fase 104-06: mapa media_type -> payload.type do gupshup-send (fix do bug 'file' rejeitado).
import { gupshupOutboundType } from '../_shared/media-types.ts'

// Fase 65-02 (IA-04/IA-10): envio REAL pelo canal da conversa.
// gupshup-send insere a propria row em messages_crmecoup -> caller NAO insere nesse caso.
async function dispatchToChannel(supabase: any, args: {
  channelType: string; channelId: string; conversationId: string;
  contact: { phone: string | null; external_id: string | null };
  body: string; mediaUrl?: string; mediaType?: string;
}): Promise<{ providerMessageId: string | null; rowInsertedByProvider: boolean }> {
  const { channelType, channelId, conversationId, contact, body, mediaUrl, mediaType } = args
  if (channelType === 'whatsapp') {
    const { data, error } = await supabase.functions.invoke('uazapi-send', {
      body: { channel_id: channelId, phone: contact.phone, message: body,
        ...(mediaUrl && mediaType && { media_url: mediaUrl, media_type: mediaType }) },
    })
    if (error) throw new Error(`Falha no envio WhatsApp: ${error.message}`)
    return { providerMessageId: data?.uazapi_response?.id || data?.uazapi_response?.message_id || data?.id || null, rowInsertedByProvider: false }
  }
  if (channelType === 'whatsapp_cloud') {
    const isMedia = !!(mediaUrl && mediaType)
    const payload: Record<string, any> = { channel_id: channelId, to: contact.phone, type: isMedia ? mediaType : 'text' }
    if (isMedia) { payload.media_url = mediaUrl; if (body && mediaType !== 'audio' && mediaType !== 'sticker') payload.caption = body }
    else payload.body = body
    const { data, error } = await supabase.functions.invoke('whatsapp-cloud-send', { body: payload })
    if (error) throw new Error(`Falha no envio WhatsApp Cloud: ${error.message}`)
    return { providerMessageId: data?.messages?.[0]?.id || data?.wamid || data?.id || null, rowInsertedByProvider: false }
  }
  if (channelType === 'ig') {
    const { data, error } = await supabase.functions.invoke('instagram-send', {
      body: { channel_id: channelId, conversation_id: conversationId, recipient_id: contact.external_id, message: body,
        ...(mediaUrl && mediaType && { media_url: mediaUrl, media_type: mediaType }) },
    })
    if (error) throw new Error(`Falha no envio Instagram: ${error.message}`)
    return { providerMessageId: data?.message_id || null, rowInsertedByProvider: false }
  }
  if (channelType === 'whatsapp_gupshup') {
    // Fase 88: mídia pela IA no canal oficial. Antes era SEMPRE type:'text' e a mídia
    // era descartada em silêncio. Fase 104-06: 'file' NAO e o payload.type esperado pelo
    // gupshup-send (VALID_TYPES rejeita) — e so o formato INTERNO do JSON da Gupshup pra
    // documento. gupshupOutboundType mapeia media_type -> payload.type correto.
    const isMedia = !!(mediaUrl && mediaType)
    const gsType = isMedia ? gupshupOutboundType(mediaType) : 'text'
    const payload: Record<string, any> = { channel_id: channelId, conversation_id: conversationId, to: contact.phone, type: gsType }
    if (isMedia) {
      payload.media_url = mediaUrl
      if (body && gsType !== 'audio' && gsType !== 'sticker') payload.caption = body
    } else {
      payload.body = body
    }
    const { error } = await supabase.functions.invoke('gupshup-send', { body: payload })
    if (error) throw new Error(`Falha no envio Gupshup: ${error.message}`)
    return { providerMessageId: null, rowInsertedByProvider: true }
  }
  throw new Error(`Canal '${channelType}' nao suporta envio pela IA`)
}

// Fase 90.3: handoff move os deals do lead pra "Escalado para humano" no SERVIDOR.
// O humano trabalha olhando o PIPELINE, não o Inbox — confiar no modelo pra mover
// (sequência get_pipeline_stages → update_deal_stage) falhava às vezes ou movia o
// deal errado (o "- Conversa" em vez do deal do atleta). Agora é garantia do sistema.
// Falha aqui NUNCA derruba o handoff (best-effort com log).
async function moveDealsToEscalado(
  supabase: any,
  orgId: string,
  contactId: string | null,
  conversationId: string | null,
): Promise<{ moved: number }> {
  try {
    const { data: stages } = await supabase
      .from('stages_crmecoup')
      .select('id, pipeline_id, name')
      .eq('org_id', orgId)
      .ilike('name', 'escalado%')
    if (!stages || stages.length === 0) {
      console.log('moveDealsToEscalado: org sem estágio "Escalado..." — nada a mover')
      return { moved: 0 }
    }
    const stageByPipeline = new Map(stages.map((s: any) => [s.pipeline_id, s]))
    const fallback = stages[0]

    // Deals abertos do lead: por contato E por conversa (deals criados pela IA
    // via create_deal não têm conversation_id; o automático "- Conversa" tem).
    let query = supabase
      .from('deals_crmecoup')
      .select('id, pipeline_id, stage_id')
      .eq('org_id', orgId)
      .or('outcome.is.null,outcome.eq.open')
    if (contactId && conversationId) {
      query = query.or(`contact_id.eq.${contactId},conversation_id.eq.${conversationId}`)
    } else if (contactId) {
      query = query.eq('contact_id', contactId)
    } else if (conversationId) {
      query = query.eq('conversation_id', conversationId)
    } else {
      return { moved: 0 }
    }
    const { data: deals } = await query
    if (!deals || deals.length === 0) return { moved: 0 }

    let moved = 0
    for (const d of deals) {
      const target = stageByPipeline.get(d.pipeline_id) || fallback
      if (d.stage_id === target.id) continue
      const patch: Record<string, any> = { stage_id: target.id }
      if (target.pipeline_id !== d.pipeline_id) {
        // estágio "Escalado" só existe em outro pipeline → migra o deal junto
        patch.pipeline_id = target.pipeline_id
        patch.position = null
      }
      const { error } = await supabase
        .from('deals_crmecoup')
        .update(patch)
        .eq('id', d.id)
        .eq('org_id', orgId)
      if (!error) moved++
      else console.error(`moveDealsToEscalado: falha ao mover deal ${d.id}:`, error.message)
    }
    console.log(`moveDealsToEscalado: ${moved} deal(s) movidos pra "Escalado" (contact=${contactId})`)
    return { moved }
  } catch (e) {
    console.error('moveDealsToEscalado falhou (handoff continua válido):', e)
    return { moved: 0 }
  }
}

// Fase 43-05: tools CRM que aceitam contact_id e podem auto-resolver
const CONTACT_TOOLS = new Set([
  'get_contact_info',
  'add_tag',
  'remove_tag',
  'update_contact',
  'create_deal',
  'log_interaction',
])

// Rate limit: 60 requests per minute per org (individual tool executions, called from ai-chat-with-tools loop)
const orgLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 })

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    // --- AUTH CHECK ---
    // verifyJWTOrCron aceita: user JWT, service_role JWT (internal call), ou CRON_SECRET
    const auth = await verifyJWTOrCron(req)
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401)
    }

    const supabase = auth.supabaseAdmin
    // auth.supabaseAdmin e tipado possivelmente null; apos o guard de auth.error
    // esta sempre setado (ver _shared/auth.ts AuthResult). Guard defensivo.
    if (!supabase) return errorResponse('auth: missing admin client', 500)

    // Rate limiting by org_id
    let body: any
    try {
      const orgResult = await getOrgKey(req)
      body = orgResult.body
      const rateResult = orgLimiter.check(orgResult.orgId)
      if (!rateResult.allowed) {
        return tooManyRequestsResponse(rateResult, corsH)
      }
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid request body' }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      )
    }

    const {
      function_name,
      arguments: functionArgs,
      org_id,
      execution_id,
      node_execution_id,
      // Fase 39-02: context propagado por ai-chat-with-tools pra tools de handoff
      conversation_id: ctxConversationId = null,
      contact_id: ctxContactId = null,
    } = body

    // --- INPUT VALIDATION (Fase 41-01) ---
    // Retorna 400 explicito em vez de 500 quando body invalido
    if (!function_name || typeof function_name !== 'string') {
      return errorResponse('Missing or invalid field: function_name (must be a non-empty string)', 400, req.headers.get('origin'))
    }
    if (!org_id || typeof org_id !== 'string') {
      return errorResponse('Missing or invalid field: org_id (must be a non-empty string)', 400, req.headers.get('origin'))
    }
    if (functionArgs !== undefined && functionArgs !== null && (typeof functionArgs !== 'object' || Array.isArray(functionArgs))) {
      return errorResponse('Field arguments must be an object (or omitted)', 400, req.headers.get('origin'))
    }

    // --- ORG ACCESS CHECK ---
    // Pular checkOrgAccess se chamada interna (service_role/cron sem user.id)
    if (auth.source === 'jwt' && auth.user?.id) {
      const orgAccess = await checkOrgAccess(supabase, auth.user.id, org_id)
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403)
      }
    }

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // Chamada com frequencia pelo loop do ai-chat-with-tools; limite mais alto.
    const rlPg = await checkRateLimitPg(supabase, org_id, 'ai-function-executor', {
      limit: 240,
      windowSeconds: 60,
    })
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH)
    }

    // --- 43-05: AUTO-INJECT contact_id pra CRM tools ---
    // Quando AI nao passa contact_id/phone/email/name mas tem um contato na conversa
    if (CONTACT_TOOLS.has(function_name) && ctxContactId) {
      if (!functionArgs.contact_id && !functionArgs.phone && !functionArgs.email && !functionArgs.name) {
        functionArgs.contact_id = ctxContactId
        console.log(`  📌 Auto-injected contact_id=${ctxContactId} for ${function_name}`)
      }
    }

    console.log(`Executing tool: ${function_name}`, functionArgs)

    const startTime = Date.now()
    let result: any = null
    let status = 'pending'
    let errorMessage: string | null = null
    let errorCode: string | null = null

    try {
      // =====================================================
      // CHECK IF IT'S A CUSTOM TOOL
      // =====================================================
      const { data: customTool } = await supabase
        .from('custom_ai_tools_crmecoup')
        .select('id')
        .eq('name', function_name)
        .eq('org_id', org_id)
        .eq('is_active', true)
        .single()

      if (customTool) {
        console.log(`🔧 Custom tool detected: ${function_name}`)

        // Call custom-tool-executor
        const { data: customResult, error: customError } = await supabase.functions.invoke('custom-tool-executor', {
          body: {
            tool_name: function_name,
            org_id,
            arguments: functionArgs,
            dry_run: false,
          },
        })

        if (customError) throw customError

        result = customResult.result
        status = 'success'
      }
      // =====================================================
      // CRM TOOLS
      // =====================================================
      else if (function_name === 'get_contact_info') {
        const { contact_id, phone, email, name } = functionArgs

        let query = supabase
          .from('contacts_crmecoup')
          .select('*')
          .eq('org_id', org_id)

        if (contact_id) {
          query = query.eq('id', contact_id)
          const { data, error } = await query.single()
          if (error) throw error
          result = data
        } else if (phone) {
          // Tentar busca exata primeiro
          query = query.eq('phone', phone)
          let { data, error } = await query.limit(10)

          // Se não encontrou, tentar busca parcial
          if (!data || data.length === 0) {
            query = supabase
              .from('contacts_crmecoup')
              .select('*')
              .eq('org_id', org_id)
              .ilike('phone', `%${escapeIlike(phone)}%`)
            const partialResult = await query.limit(10)
            data = partialResult.data
            error = partialResult.error
          }

          if (error) throw error
          if (!data || data.length === 0) {
            throw new Error(`Nenhum contato encontrado com telefone: ${phone}`)
          }
          result = data.length === 1 ? data[0] : {
            message: `Encontrados ${data.length} contatos`,
            contacts: data.map(c => ({ id: c.id, name: c.name, phone: c.phone, email: c.email }))
          }
        } else if (email) {
          query = query.ilike('email', `%${escapeIlike(email)}%`)
          const { data, error } = await query.limit(10)
          if (error) throw error
          if (!data || data.length === 0) {
            throw new Error(`Nenhum contato encontrado com email: ${email}`)
          }
          result = data.length === 1 ? data[0] : {
            message: `Encontrados ${data.length} contatos`,
            contacts: data.map(c => ({ id: c.id, name: c.name, phone: c.phone, email: c.email }))
          }
        } else if (name) {
          query = query.ilike('name', `%${escapeIlike(name)}%`)
          const { data, error } = await query.limit(10)
          if (error) throw error
          if (!data || data.length === 0) {
            throw new Error(`Nenhum contato encontrado com nome: ${name}`)
          }
          result = data.length === 1 ? data[0] : {
            message: `Encontrados ${data.length} contatos`,
            contacts: data.map(c => ({ id: c.id, name: c.name, phone: c.phone, email: c.email }))
          }
        } else {
          throw new Error('Forneça ao menos um parâmetro: contact_id, phone, email ou name')
        }

        status = 'success'

      } else if (function_name === 'create_contact') {
        const { name, phone, email, notes } = functionArgs

        // Validar que pelo menos nome está presente
        if (!name) {
          throw new Error('Nome do contato é obrigatório')
        }

        // XSS prevention: strip HTML tags from all string inputs
        const safeName = stripHtmlTags(name);
        const safePhone = phone ? stripHtmlTags(phone) : null;
        const safeEmail = email ? stripHtmlTags(email) : null;
        const safeNotes = notes ? stripHtmlTags(notes) : undefined;

        // Preparar attributes_json com notes se fornecido
        const attributesJson: any = {}
        if (safeNotes) {
          attributesJson.notes = safeNotes
        }

        // Criar contato
        const { data, error } = await supabase
          .from('contacts_crmecoup')
          .insert({
            org_id,
            name: safeName,
            phone: safePhone,
            email: safeEmail,
            attributes_json: attributesJson,
          })
          .select()
          .single()

        if (error) throw error
        result = data
        status = 'success'

      } else if (function_name === 'update_contact') {
        const { contact_id, updates } = functionArgs

        // XSS prevention: strip HTML tags from all string values in updates
        const safeUpdates = sanitizeObject(updates);

        const { data, error } = await supabase
          .from('contacts_crmecoup')
          .update(safeUpdates)
          .eq('id', contact_id)
          .eq('org_id', org_id)
          .select()
          .single()

        if (error) throw error
        result = data
        status = 'success'

      } else if (function_name === 'create_deal') {
        const { contact_id, title, value, pipeline_id, stage_id, stage_name, description } = functionArgs

        // Validate required fields
        if (!contact_id) {
          throw new Error('contact_id e obrigatorio para criar um deal');
        }

        if (!title) {
          throw new Error('title e obrigatorio para criar um deal');
        }

        // Validate value is non-negative
        if (value !== undefined && value !== null && (typeof value !== 'number' || value < 0)) {
          throw new Error('value deve ser um numero >= 0');
        }

        // Buscar pipeline padrão se não especificado
        let actualPipelineId = pipeline_id
        let actualStageId = stage_id

        if (!actualPipelineId) {
          const { data: defaultPipeline } = await supabase
            .from('pipelines_crmecoup')
            .select('id, stages_crmecoup(id, name)')
            .eq('org_id', org_id)
            .order('created_at')
            .limit(1)
            .single()

          actualPipelineId = defaultPipeline?.id

          // Se stage_name foi fornecido, buscar o stage pelo nome
          if (stage_name && defaultPipeline?.stages_crmecoup) {
            const stageMatch = defaultPipeline.stages_crmecoup.find(
              (s: any) => s.name.toLowerCase().includes(stage_name.toLowerCase())
            )
            actualStageId = stageMatch?.id || defaultPipeline.stages_crmecoup[0]?.id
          } else {
            actualStageId = defaultPipeline?.stages_crmecoup?.[0]?.id
          }
        } else if (stage_name && !actualStageId) {
          // Se pipeline_id foi fornecido mas stage_id não, buscar pelo nome
          const { data: stages } = await supabase
            .from('stages_crmecoup')
            .select('id, name')
            .eq('pipeline_id', actualPipelineId)
            .ilike('name', `%${escapeIlike(stage_name)}%`)
            .limit(1)
            .single()

          actualStageId = stages?.id
        }

        if (!actualStageId) {
          throw new Error('Stage não encontrado. Forneça stage_id ou stage_name válido.')
        }

        const { data, error } = await supabase
          .from('deals_crmecoup')
          .insert({
            org_id,
            contact_id,
            title,
            value: value || 0,
            pipeline_id: actualPipelineId,
            stage_id: actualStageId,
            intent: description || null,
          })
          .select()
          .single()

        if (error) throw error
        result = data
        status = 'success'

      } else if (function_name === 'update_deal_stage') {
        const { deal_id, stage_id, reason } = functionArgs

        const updateData: Record<string, any> = { stage_id }
        if (reason) {
          updateData.intent = `Movido: ${reason}`
        }

        const { data, error } = await supabase
          .from('deals_crmecoup')
          .update(updateData)
          .eq('id', deal_id)
          .eq('org_id', org_id)
          .select()
          .single()

        if (error) throw error
        result = data
        status = 'success'

      } else if (function_name === 'get_deal_info') {
        const { deal_id } = functionArgs

        const { data, error } = await supabase
          .from('deals_crmecoup')
          .select('*, contacts_crmecoup(*), pipelines_crmecoup(*), stages_crmecoup(*)')
          .eq('id', deal_id)
          .eq('org_id', org_id)
          .single()

        if (error) throw error
        result = data
        status = 'success'

      } else if (function_name === 'add_tag') {
        // Fase 65-02 (ISSUE-54): usa tags_crmecoup + contact_tags_crmecoup (sistema real)
        const { contact_id: tagContactId, tag_name } = functionArgs
        if (!tagContactId || !tag_name) throw new Error('contact_id e tag_name sao obrigatorios')
        const { data: tagContact } = await supabase
          .from('contacts_crmecoup').select('id').eq('id', tagContactId).eq('org_id', org_id).single()
        if (!tagContact) throw new Error(`Contato nao encontrado: ${tagContactId}`)
        const safeTagName = stripHtmlTags(tag_name).trim()
        let { data: tag } = await supabase
          .from('tags_crmecoup').select('id, name').eq('org_id', org_id).ilike('name', escapeIlike(safeTagName)).maybeSingle()
        if (!tag) {
          const { data: newTag, error: tagErr } = await supabase
            .from('tags_crmecoup').insert({ org_id, name: safeTagName }).select('id, name').single()
          if (tagErr) throw tagErr
          tag = newTag
        }
        const { error: linkErr } = await supabase
          .from('contact_tags_crmecoup')
          .upsert({ contact_id: tagContactId, tag_id: tag.id, org_id }, { onConflict: 'contact_id,tag_id', ignoreDuplicates: true })
        if (linkErr) throw linkErr
        result = { success: true, tag: tag.name }
        status = 'success'

      } else if (function_name === 'remove_tag') {
        // Fase 65-02 (ISSUE-54): usa tags_crmecoup + contact_tags_crmecoup (sistema real)
        const { contact_id: rmContactId, tag_name: rmTagName } = functionArgs
        if (!rmContactId || !rmTagName) throw new Error('contact_id e tag_name sao obrigatorios')
        const { data: rmTag } = await supabase
          .from('tags_crmecoup').select('id, name').eq('org_id', org_id).ilike('name', escapeIlike(stripHtmlTags(rmTagName).trim())).maybeSingle()
        if (!rmTag) {
          result = { success: true, message: `Tag "${rmTagName}" nao existe` }
          status = 'success'
        } else {
          const { error: delErr } = await supabase
            .from('contact_tags_crmecoup').delete().eq('contact_id', rmContactId).eq('tag_id', rmTag.id).eq('org_id', org_id)
          if (delErr) throw delErr
          result = { success: true, tag: rmTag.name, removed: true }
          status = 'success'
        }

      } else if (function_name === 'get_pipeline_stages') {
        const { pipeline_id } = functionArgs

        let query = supabase
          .from('stages_crmecoup')
          .select('*, pipelines_crmecoup!inner(name, org_id)')
          .eq('pipelines_crmecoup.org_id', org_id)
          .order('position')

        if (pipeline_id) {
          query = query.eq('pipeline_id', pipeline_id)
        }

        const { data, error } = await query
        if (error) throw error
        result = data
        status = 'success'

      // =====================================================
      // COMMUNICATION TOOLS
      // =====================================================
      } else if (function_name === 'send_message') {
        const { contact_id, body, channel_type, media_url, media_type } = functionArgs

        // 1. Buscar conversacao ativa com tipo do canal
        const { data: conversation, error: convErr } = await supabase
          .from('conversations_crmecoup')
          .select('id, channel_id, org_id, channels_crmecoup(type)')
          .eq('contact_id', contact_id)
          .eq('org_id', org_id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (convErr) throw convErr
        if (!conversation) throw new Error('Nenhuma conversa encontrada para este contato')

        // 2. Buscar contato para telefone/external_id
        const { data: contactData, error: contactErr } = await supabase
          .from('contacts_crmecoup')
          .select('phone, external_id')
          .eq('id', contact_id)
          .eq('org_id', org_id)
          .single()
        if (contactErr || !contactData) throw new Error(`Contato nao encontrado: ${contact_id}`)

        // 3. Dispatch real pelo canal (throw honesto se falhar)
        const channelType = (conversation.channels_crmecoup as any)?.type || channel_type || 'whatsapp'
        const dispatch = await dispatchToChannel(supabase, {
          channelType,
          channelId: conversation.channel_id,
          conversationId: conversation.id,
          contact: { phone: contactData.phone, external_id: contactData.external_id },
          body,
          mediaUrl: media_url,
          // Fase 88: a IA agora escolhe o tipo (video/image/audio/document); antes era
          // fixado em 'image' e vídeo saía etiquetado errado. Default image (back-compat).
          mediaType: media_url ? (media_type || 'image') : undefined,
        })

        // 4. Inserir row somente se o provider nao inseriu (gupshup insere a propria row)
        let messageId: string | null = null
        if (!dispatch.rowInsertedByProvider) {
          // Dedup por provider_message_id (previne duplicata se retry)
          if (dispatch.providerMessageId) {
            const { data: existing } = await supabase
              .from('messages_crmecoup')
              .select('id')
              .eq('provider_message_id', dispatch.providerMessageId)
              .eq('org_id', org_id)
              .maybeSingle()
            if (existing) {
              messageId = existing.id
            }
          }
          if (!messageId) {
            const { data: msgRow, error: msgErr } = await supabase
              .from('messages_crmecoup')
              .insert({
                org_id,
                contact_id,
                conversation_id: conversation.id,
                body,
                media_url: media_url || null,
                direction: 'out',
                status: 'sent',
                provider_message_id: dispatch.providerMessageId,
                metadata_json: { ai_tool_sent: true },
              })
              .select('id')
              .single()
            if (msgErr) throw msgErr
            messageId = msgRow.id
          }
        }

        result = { message_id: messageId, status: 'sent', provider_message_id: dispatch.providerMessageId }
        status = 'success'

      } else if (function_name === 'send_template') {
        const { contact_id, template_name, variables = {} } = functionArgs

        // Validações
        if (!contact_id) {
          throw new Error('Campo contact_id é obrigatório')
        }

        if (!template_name) {
          throw new Error('Campo template_name é obrigatório')
        }

        // 1. Buscar template (fonte do texto de sessão — usado só no ramo whatsapp/ig)
        const { data: template, error: templateError } = await supabase
          .from('message_templates_crmecoup')
          .select('*')
          .eq('org_id', org_id)
          .eq('name', template_name)
          .eq('is_active', true)
          .single()

        if (templateError || !template) {
          throw new Error(`Template não encontrado ou inativo: ${template_name}`)
        }

        // 2. Buscar contato
        const { data: contact, error: contactError } = await supabase
          .from('contacts_crmecoup')
          .select('id, name, phone, email')
          .eq('id', contact_id)
          .eq('org_id', org_id)
          .single()

        if (contactError || !contact) {
          throw new Error(`Contato não encontrado: ${contact_id}`)
        }

        // 3. Buscar conversa ativa do contato com tipo do canal
        const { data: conversation, error: convError } = await supabase
          .from('conversations_crmecoup')
          .select('id, channel_id, channels_crmecoup(type)')
          .eq('contact_id', contact_id)
          .eq('org_id', org_id)
          .order('last_message_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (convError || !conversation) {
          throw new Error(`Nenhuma conversa ativa encontrada para o contato ${contact.name || contact_id}`)
        }

        // AI-03 (Fase 100-03): em canal oficial (Cloud/Gupshup), texto de sessão
        // (template.content) é REJEITADO pela Meta fora da janela de 24h — o agente
        // "não reativa" o lead. Ramifica por tipo do canal da conversa e manda um HSM
        // aprovado de verdade (mirror automation-executor:1770-2016). Cobre templates
        // com parâmetros de CORPO; header com mídia/botão dinâmico é fast-follow.
        const tplChannelType = (conversation.channels_crmecoup as any)?.type || 'whatsapp'
        // NÃO prependar 55 às cegas (ver bug telefone internacional); só remove não-dígitos.
        const to = (contact.phone || '').replace(/\D/g, '')

        if (tplChannelType === 'whatsapp_gupshup') {
          const { data: gsTpl } = await supabase
            .from('gupshup_templates_crmecoup')
            .select('id, status')
            .eq('org_id', org_id).eq('name', template_name).eq('status', 'APPROVED')
            .maybeSingle()
          if (!gsTpl) throw new Error(`send_template: nenhum template Gupshup APROVADO chamado "${template_name}" (canal oficial exige HSM aprovado, não texto de sessão)`)
          if (!to) throw new Error('send_template: contato sem telefone')
          const idx = Object.keys(variables).map((k) => parseInt(k, 10)).filter((n) => Number.isFinite(n) && n >= 1)
          const params: string[] = []
          for (let i = 1; i <= (idx.length ? Math.max(...idx) : 0); i++) params.push(String((variables as any)[String(i)] ?? ''))
          const { data: gsData, error: gsErr } = await supabase.functions.invoke('gupshup-template-send', {
            body: { channel_id: conversation.channel_id, to, template_id: gsTpl.id, params },
          })
          if (gsErr) throw new Error(`send_template (Gupshup HSM) falhou: ${gsErr.message}`)
          try { await supabase.rpc('increment_template_usage', { p_template_id: template.id }) } catch { /* non-fatal */ }
          result = { success: true, template_used: template_name, provider: 'whatsapp_gupshup', hsm: true, provider_response: gsData }
          status = 'success'

        } else if (tplChannelType === 'whatsapp_cloud') {
          // Template oficial resolvido pelo MESMO nome, aprovado NESTE canal.
          const { data: wcTpl } = await supabase
            .from('whatsapp_cloud_templates_crmecoup')
            .select('id, name, language, category, components, status')
            .eq('channel_id', conversation.channel_id)
            .eq('name', template_name)
            .eq('status', 'APPROVED')
            .maybeSingle()
          if (!wcTpl) throw new Error(`send_template: nenhum template Cloud APROVADO chamado "${template_name}" neste canal (canal oficial exige HSM aprovado, não texto de sessão)`)
          if (!to) throw new Error('send_template: contato sem telefone')

          const spec = parseTemplateParams(wcTpl.category, (wcTpl.components || []) as any)
          // Body params vindos das MESMAS `variables` do agente, mapeadas
          // posicionalmente à ordem de spec.bodyVars (escopo: só corpo).
          const bodyValues: Record<string, string> = {}
          const varList = Object.values(variables).map((v) => String(v ?? ''))
          spec.bodyVars.forEach((name, i) => { bodyValues[name] = varList[i] ?? '' })
          const values: Parameters<typeof buildSendComponents>[1] = { body: bodyValues, buttons: {}, cards: {} }
          const missing = missingParams(spec, values)
          if (missing.length > 0) {
            throw new Error(`send_template: parâmetros faltando no template "${template_name}": ${missing.join(', ')}`)
          }
          const components = buildSendComponents(spec, values)

          // Pré-inserir a mensagem com automation_sent:true ANTES do envio: sem a marca,
          // o trigger de handover interpreta como mensagem de humano e pausa a IA da
          // conversa (mirror automation-executor:1882-1910).
          const { data: preMsg, error: preErr } = await supabase
            .from('messages_crmecoup')
            .insert({
              org_id,
              conversation_id: conversation.id,
              contact_id,
              direction: 'out',
              body: `[template:${wcTpl.name}]`,
              status: 'queued',
              metadata_json: { automation_sent: true, ai_tool_sent: true, wacl_template: { name: wcTpl.name, language: wcTpl.language, components } },
            })
            .select('id')
            .single()
          if (preErr || !preMsg) throw new Error(`send_template: falha ao preparar mensagem: ${preErr?.message || 'insert vazio'}`)

          const { data: wcData, error: wcErr } = await supabase.functions.invoke('whatsapp-cloud-send', {
            body: {
              channel_id: conversation.channel_id,
              conversation_id: conversation.id,
              message_id: preMsg.id,
              to,
              type: 'template',
              template: { name: wcTpl.name, language: wcTpl.language, components },
            },
          })
          if (wcErr) {
            await supabase.from('messages_crmecoup').update({ status: 'failed' }).eq('id', preMsg.id)
            throw new Error(`send_template (Cloud HSM) falhou: ${wcErr.message}`)
          }
          try { await supabase.rpc('increment_template_usage', { p_template_id: template.id }) } catch { /* non-fatal */ }
          result = { success: true, template_used: template_name, provider: 'whatsapp_cloud', hsm: true, message_id: preMsg.id, provider_response: wcData }
          status = 'success'

        } else {
          // Canal de sessão (whatsapp/ig) — texto de sessão continua válido aqui.
          let messageBody = template.content

          // Substituir cada variável fornecida
          Object.entries(variables).forEach(([key, value]) => {
            const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g')
            messageBody = messageBody.replace(regex, String(value))
          })

          // Detectar variáveis não substituídas
          const unsubstitutedVars = messageBody.match(/\{\{.*?\}\}/g)
          if (unsubstitutedVars) {
            console.warn(`Variáveis não substituídas no template "${template_name}":`, unsubstitutedVars)
            // Substituir por string vazia para não enviar variável crua
            messageBody = messageBody.replace(/\{\{.*?\}\}/g, '[não informado]')
          }

          // Validar tamanho da mensagem (WhatsApp limit: 4096 caracteres)
          if (messageBody.length > 4096) {
            throw new Error(`Mensagem muito longa (${messageBody.length} caracteres). Máximo: 4096`)
          }

          // Dispatch real pelo canal (throw honesto se falhar)
          const tplDispatch = await dispatchToChannel(supabase, {
            channelType: tplChannelType,
            channelId: conversation.channel_id,
            conversationId: conversation.id,
            contact: { phone: contact.phone, external_id: (contact as any).external_id || null },
            body: messageBody,
          })

          // Incrementar contador de uso do template (so apos envio bem-sucedido)
          await supabase.rpc('increment_template_usage', { p_template_id: template.id })

          // Inserir row se o provider nao inseriu
          let tplMessageId: string | null = null
          if (!tplDispatch.rowInsertedByProvider) {
            const { data: tplMsg, error: tplMsgErr } = await supabase
              .from('messages_crmecoup')
              .insert({
                org_id,
                contact_id,
                conversation_id: conversation.id,
                body: messageBody,
                direction: 'out',
                status: 'sent',
                provider_message_id: tplDispatch.providerMessageId,
                metadata_json: { ai_tool_sent: true, template_name },
              })
              .select('id')
              .single()
            if (tplMsgErr) throw tplMsgErr
            tplMessageId = tplMsg.id
          }

          result = {
            success: true,
            message: `Template "${template_name}" enviado com sucesso para ${contact.name || contact.phone}`,
            template_used: template_name,
            message_sent: {
              id: tplMessageId,
              body: messageBody,
              conversation_id: conversation.id,
              contact_name: contact.name
            },
            variables_used: variables,
            unsubstituted_vars: unsubstitutedVars || []
          }

          status = 'success'
        }

      // =====================================================
      // TASK TOOLS (Fase 65-02 - IA-18)
      // =====================================================
      } else if (function_name === 'create_task') {
        const { title, description, due_date, assigned_to, contact_id: taskContactId, priority } = functionArgs
        if (!title) throw new Error('Campo title e obrigatorio')
        if (!taskContactId) throw new Error('Campo contact_id e obrigatorio')
        const validPriorities = ['low', 'medium', 'high']
        const safePriority = validPriorities.includes(priority) ? priority : 'medium'
        if (due_date && isNaN(new Date(due_date).getTime())) {
          throw new Error('Campo due_date tem formato invalido. Use ISO 8601: 2026-06-15T14:00:00Z')
        }
        const { data: taskContact, error: tcErr } = await supabase
          .from('contacts_crmecoup').select('id, name').eq('id', taskContactId).eq('org_id', org_id).single()
        if (tcErr || !taskContact) throw new Error(`Contato nao encontrado: ${taskContactId}`)
        const { data: task, error: taskErr } = await supabase
          .from('tasks_crmecoup')
          .insert({
            org_id, title: stripHtmlTags(title),
            description: description ? stripHtmlTags(description) : null,
            status: 'pending', priority: safePriority, contact_id: taskContactId,
            assigned_to: assigned_to || null, due_date: due_date || null,
            created_by: null, metadata: { created_by_ai: true },
          })
          .select().single()
        if (taskErr) throw taskErr
        result = { success: true, task_id: task.id, title: task.title, priority: task.priority, due_date: task.due_date, contact_name: taskContact.name }
        status = 'success'

      } else if (function_name === 'list_tasks') {
        const { contact_id: listContactId, assigned_to: listAssignedTo, status: taskStatus } = functionArgs
        let q: any = supabase.from('tasks_crmecoup')
          .select('id, title, description, status, priority, due_date, contact_id, assigned_to')
          .eq('org_id', org_id)
        if (listContactId) q = q.eq('contact_id', listContactId)
        if (listAssignedTo) q = q.eq('assigned_to', listAssignedTo)
        if (taskStatus && ['pending', 'completed'].includes(taskStatus)) q = q.eq('status', taskStatus)
        const { data: tasks, error: listErr } = await q.order('due_date', { ascending: true, nullsFirst: false }).limit(20)
        if (listErr) throw listErr
        result = { tasks: tasks || [], total: tasks?.length || 0 }
        status = 'success'

      // =====================================================
      // AUTOMATION TOOLS
      // =====================================================
      } else if (function_name === 'request_human_agent') {
        const { conversation_id, reason = 'Cliente solicitou atendimento humano' } = functionArgs

        // Validações
        if (!conversation_id) {
          throw new Error('Campo conversation_id é obrigatório')
        }

        // Verificar se conversa existe e pertence à org
        const { data: conversation, error: convError } = await supabase
          .from('conversations_crmecoup')
          .select('id, contact_id, is_ai_enabled, contacts_crmecoup(name, phone)')
          .eq('id', conversation_id)
          .eq('org_id', org_id)
          .single()

        if (convError || !conversation) {
          throw new Error(`Conversa não encontrada: ${conversation_id}`)
        }

        // Verificar se já está em modo manual
        if (!conversation.is_ai_enabled) {
          result = {
            success: false,
            message: 'Conversa já está em atendimento humano',
            conversation_id,
            is_ai_enabled: false
          }
          status = 'success'
          // Não é erro, apenas aviso
        } else {
          // Solicitar handover via função SQL
          const { data: handoverResult, error: handoverError } = await supabase
            .rpc('request_handover_to_human', {
              p_conversation_id: conversation_id,
              p_reason: reason
            })

          if (handoverError) throw handoverError

          const handoverData = handoverResult[0]

          if (!handoverData.success) {
            throw new Error(handoverData.message)
          }

          const contactInfo: any = conversation.contacts_crmecoup
          const contactName = contactInfo?.name || contactInfo?.phone || 'Contato'

          // Fase 90.3: mover deals do lead pro estágio "Escalado" server-side
          const { moved } = await moveDealsToEscalado(
            supabase, org_id, conversation.contact_id ?? null, conversation_id
          )

          result = {
            success: true,
            message: `Conversa transferida para atendimento humano`,
            conversation_id,
            contact_name: contactName,
            handover_reason: reason,
            is_ai_enabled: false,
            deals_moved_to_escalado: moved,
            next_steps: 'Um agente humano assumirá o atendimento em breve'
          }

          status = 'success'
        }

      } else if (function_name === 'request_human_handoff') {
        // Fase 39-02: Built-in tool pra AI solicitar handoff sem precisar saber conversation_id.
        // Usa conversation_id propagado via context (ai-chat-with-tools → ai-function-executor).
        const { reason = 'AI requested human handoff' } = functionArgs || {}
        const conversation_id = ctxConversationId || (functionArgs && functionArgs.conversation_id)

        if (!conversation_id) {
          throw new Error('request_human_handoff: conversation_id missing in context')
        }

        const { data: conversation, error: convError } = await supabase
          .from('conversations_crmecoup')
          .select('id, contact_id, is_ai_enabled, contacts_crmecoup(name, phone)')
          .eq('id', conversation_id)
          .eq('org_id', org_id)
          .single()

        if (convError || !conversation) {
          throw new Error(`Conversa não encontrada: ${conversation_id}`)
        }

        if (!conversation.is_ai_enabled) {
          result = {
            success: true,
            message: 'Conversa já está em atendimento humano',
            conversation_id,
            is_ai_enabled: false,
          }
          status = 'success'
        } else {
          const { data: handoverResult, error: handoverError } = await supabase
            .rpc('request_handover_to_human', {
              p_conversation_id: conversation_id,
              p_reason: reason,
            })

          if (handoverError) throw handoverError

          const handoverData = Array.isArray(handoverResult) ? handoverResult[0] : handoverResult

          if (handoverData && handoverData.success === false) {
            throw new Error(handoverData.message || 'Handoff failed')
          }

          const contactInfo: any = conversation.contacts_crmecoup
          const contactName = contactInfo?.name || contactInfo?.phone || 'Contato'

          // Fase 90.3: mover deals do lead pro estágio "Escalado" server-side —
          // o atendente humano acompanha o PIPELINE, não o Inbox.
          const { moved } = await moveDealsToEscalado(
            supabase, org_id, conversation.contact_id ?? null, conversation_id
          )

          result = {
            success: true,
            message: 'Handoff requested. Human attendant will take over shortly.',
            conversation_id,
            contact_name: contactName,
            handover_reason: reason,
            is_ai_enabled: false,
            deals_moved_to_escalado: moved,
            next_steps: 'Um atendente humano assumirá a conversa em breve. O deal já foi movido para o estágio de atendimento humano automaticamente — não é preciso mover manualmente.',
          }
          status = 'success'
        }

      } else if (function_name === 'trigger_automation') {
        const { automation_id, trigger_data } = functionArgs

        // SECURITY #36: validar que a automação pertence à org chamadora ANTES de invocar.
        // Sem isto, prompt-injection na IA dispararia automação de QUALQUER org por UUID
        // (consumindo recursos/WhatsApp da org dona). O automation-executor roda com
        // service-role (não revalida JWT), então a checagem de ownership vive aqui.
        const { data: autoRow } = await supabase
          .from('automations_crmecoup')
          .select('org_id')
          .eq('id', automation_id)
          .maybeSingle()
        if (!autoRow || autoRow.org_id !== org_id) {
          throw new Error('trigger_automation: automation not found in this organization')
        }

        // Chamar automation-executor (passa org_id p/ as defesas de org do executor)
        const { data, error } = await supabase.functions.invoke('automation-executor', {
          body: {
            automation_id,
            trigger_data,
            org_id,
            context: { org_id },
          }
        })

        if (error) throw error
        result = { success: true, execution_id: data.execution_id }
        status = 'success'

      } else if (function_name === 'search_knowledge_base') {
        const { query, max_results } = functionArgs

        // Chamar ai-knowledge-search
        const { data, error } = await supabase.functions.invoke('ai-knowledge-search', {
          body: {
            org_id,
            query,
            match_threshold: 0.5,
            match_count: max_results || 5,
          }
        })

        if (error) throw error
        result = data.results
        status = 'success'

      } else if (function_name === 'log_interaction') {
        const { contact_id, interaction_type, notes, metadata, deal_id, title, occurred_at } = functionArgs

        // Validações
        if (!contact_id) {
          throw new Error('Campo contact_id é obrigatório')
        }

        if (!interaction_type) {
          throw new Error('Campo interaction_type é obrigatório')
        }

        // Validar tipo de interação
        const validTypes = ['call', 'meeting', 'note', 'email', 'whatsapp', 'other']
        if (!validTypes.includes(interaction_type)) {
          throw new Error(`Tipo inválido. Use um dos seguintes: ${validTypes.join(', ')}`)
        }

        if (!notes || notes.trim().length === 0) {
          throw new Error('Campo notes é obrigatório e não pode estar vazio')
        }

        // Verificar se contact existe e pertence à org
        const { data: contact, error: contactError } = await supabase
          .from('contacts_crmecoup')
          .select('id, name')
          .eq('id', contact_id)
          .eq('org_id', org_id)
          .single()

        if (contactError || !contact) {
          throw new Error(`Contato não encontrado: ${contact_id}`)
        }

        // Se deal_id fornecido, verificar se existe
        if (deal_id) {
          const { data: deal, error: dealError } = await supabase
            .from('deals_crmecoup')
            .select('id')
            .eq('id', deal_id)
            .eq('org_id', org_id)
            .single()

          if (dealError || !deal) {
            console.warn(`Deal ${deal_id} não encontrado, criando interação sem deal`)
          }
        }

        // Validar tamanho do metadata (máx 10KB)
        const validMetadata = metadata || {}
        const metadataString = JSON.stringify(validMetadata)
        if (metadataString.length > 10000) {
          throw new Error('Campo metadata muito grande (máximo 10KB)')
        }

        // Preparar dados da interação
        const interactionData: any = {
          org_id,
          contact_id,
          interaction_type,
          notes: notes.trim(),
          metadata: validMetadata,
          created_by: null, // AI criou
        }

        if (title) {
          interactionData.title = title.trim()
        }

        if (deal_id) {
          interactionData.deal_id = deal_id
        }

        if (occurred_at) {
          // Validar formato de data
          const parsedDate = new Date(occurred_at)
          if (isNaN(parsedDate.getTime())) {
            throw new Error('Campo occurred_at tem formato inválido. Use ISO 8601: 2025-01-27T14:30:00Z')
          }
          interactionData.occurred_at = occurred_at
        }

        // Criar interação
        const { data: interaction, error: interactionError } = await supabase
          .from('interactions_crmecoup')
          .insert(interactionData)
          .select()
          .single()

        if (interactionError) throw interactionError

        result = {
          success: true,
          message: `Interação registrada com sucesso para ${contact.name}`,
          interaction: {
            id: interaction.id,
            contact_id: interaction.contact_id,
            contact_name: contact.name,
            interaction_type: interaction.interaction_type,
            title: interaction.title,
            occurred_at: interaction.occurred_at,
            created_at: interaction.created_at
          }
        }

        status = 'success'

      } else {
        throw new Error(`Tool não implementada: ${function_name}`)
      }

    } catch (error: any) {
      console.error(`Error executing ${function_name}:`, error)
      status = 'failed'
      // Fase 43-04: categorizar erro pra AI tratar
      if (error instanceof ToolError) {
        errorMessage = error.userMessage
        errorCode = error.code
      } else {
        const cat = categorizeError(error)
        errorMessage = cat.userMessage
        errorCode = cat.code
      }
      result = null
    }

    const duration = Date.now() - startTime

    // Registrar execução da tool
    const { error: logError } = await supabase
      .from('ai_function_calls_crmecoup')
      .insert({
        execution_id,
        node_execution_id,
        org_id,
        // Fase 90: escopo por conversa — o histórico do ai_chat filtra por esta
        // coluna pra não vazar tool calls de conversas paralelas da mesma org
        conversation_id: ctxConversationId,
        function_name,
        arguments: functionArgs,
        result,
        status,
        error_message: errorMessage,
        duration_ms: duration,
        completed_at: new Date().toISOString(),
      })

    if (logError) {
      console.error('Failed to log function call:', logError)
    }

    // Atualizar contadores da tool
    if (status === 'success') {
      await supabase.rpc('increment_tool_execution', {
        p_org_id: org_id,
        p_tool_name: function_name
      })
    }

    return new Response(
      JSON.stringify({
        success: status === 'success',
        result,
        error: errorMessage,
        error_code: errorCode,
        duration_ms: duration,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    )
  } catch (error: any) {
    console.error('Function executor error:', error)
    return new Response(
      JSON.stringify({
        success: false,
        error: sanitizeError(error),
      }),
      {
        status: 400,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    )
  }
})
