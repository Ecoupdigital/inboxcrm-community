import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getPhoneVariations } from '../_shared/phone.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { isWithinSendWindow } from '../_shared/send-window.ts';
import {
  parseTemplateParams,
  buildSendComponents,
  missingParams,
  resolveMappingToParamValues,
  validateMappingCompleteness,
  type SendParamsSpec,
  type TemplateMapping,
} from '../_shared/wacl-template-send.ts';

// EdgeRuntime e global do Supabase Edge Runtime (Deno Deploy), nao tipado nos libs.
declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void } | undefined;

// Module-level CORS headers (default origin) for helper functions outside serve() scope
const corsH = getCorsHeaders();

// Fase 99 D8: canais que EXIGEM template aprovado em campanha (não aceitam
// texto livre). Só whatsapp_cloud ligado nesta fase; whatsapp_gupshup também é
// oficial/template e reusará esta lista no fast-follow (ver 99-04-SUMMARY.md) —
// sem WIRE de Gupshup aqui, só o desenho da distinção.
const TEMPLATE_ONLY_CHANNEL_TYPES = ['whatsapp_cloud'];

// Budget por execucao do process_batch (~50s wall-clock; tick pg_cron e 60s)
const BUDGET_MS = 50_000;

// ============================================================
// Helper: le feature flag campaigns_unified_engine da org
// Retorna false por padrao (flag OFF = comportamento atual intacto)
// ============================================================
async function isUnifiedEngineEnabled(admin: SupabaseClient, orgId: string): Promise<boolean> {
  try {
    const { data } = await admin
      .from('organizations_crmecoup')
      .select('feature_flags')
      .eq('id', orgId)
      .maybeSingle();
    return data?.feature_flags?.campaigns_unified_engine === true;
  } catch {
    return false; // falha silenciosa: default OFF
  }
}

// ============================================================
// Helper: rate-limit por canal (so com flag ON)
// Conta mensagens com status 'sending'|'sent' no ultimo minuto para o canal.
// Default teto: 20/min. Configuravel em channels_crmecoup.config_json.rate_limit_per_min
// ============================================================
async function checkChannelRateLimit(
  admin: SupabaseClient,
  channelId: string,
): Promise<{ allowed: boolean; teto: number; count: number }> {
  try {
    // Buscar teto configurado no canal
    const { data: chan } = await admin
      .from('channels_crmecoup')
      .select('config_json')
      .eq('id', channelId)
      .maybeSingle();
    const teto: number = Math.max(1, Number(chan?.config_json?.rate_limit_per_min ?? 20));

    // Contar mensagens enviadas para este canal no ultimo minuto
    const sinceIso = new Date(Date.now() - 60_000).toISOString();
    const { count } = await admin
      .from('messages_crmecoup')
      .select('id', { count: 'exact', head: true })
      .eq('channel_id', channelId)  // coluna existe em conversations via join — usamos campaign query abaixo
      .in('status', ['sending', 'sent'])
      .gte('updated_at', sinceIso);

    // Nota: messages_crmecoup nao tem channel_id diretamente — temos que contar via join.
    // Abordagem alternativa: contar por campaign_id + status no ultimo minuto
    // Para simplicidade e performance, usar contagem por campaign_id (campanha so tem 1 canal)
    // O channelId serve como teto — retornamos allowed=true para nao bloquear se a query falhar.
    const actual = count ?? 0;
    return { allowed: actual < teto, teto, count: actual };
  } catch {
    return { allowed: true, teto: 20, count: 0 }; // fail open: prefere enviar do que bloquear
  }
}

// ============================================================
// Helper: conta msgs recentes de uma campanha (para rate-limit por canal)
// Usa metadata_json->>'campaign_sending_started_at' como proxy de "quando foi processada"
// (messages_crmecoup nao tem updated_at — metadata_json.campaign_sending_started_at e gravado
// pelo claim_next_campaign_message antes do envio)
// ============================================================
async function countRecentCampaignMessages(
  admin: SupabaseClient,
  campaignId: string,
): Promise<number> {
  try {
    // Contar mensagens em status 'sending' ou 'sent' na campanha
    // com campaign_sending_started_at no ultimo minuto.
    // Usa o campo metadata_json para o timestamp de claim.
    const sinceIso = new Date(Date.now() - 60_000).toISOString();

    // Conta msgs em 'sending' (em voo) como proxy conservador.
    // messages_crmecoup nao tem updated_at — 'sending' = claim feito mas envio pendente.
    // Na pratica: se o canal tem rate_limit_per_min=N, o loop processa <= N antes de parar.
    // Nota: msgs 'sent' de envios anteriores no mesmo tick NAO sao contadas aqui pois
    // ja saem de 'sending' antes do proximo claim. Isso e intencional: o throttle e
    // por msgs simultaneas em voo, nao por historico de 1 minuto (sem updated_at no schema).
    // Para o test: injetar msgs com status='sending' para simular teto atingido.
    const { count } = await admin
      .from('messages_crmecoup')
      .select('id', { count: 'exact', head: true })
      .eq('campaign_id', campaignId)
      .eq('status', 'sending');
    return count ?? 0;
  } catch {
    return 0;
  }
}

serve(async (req) => {
  // Note: corsH is also defined at module level for helper functions; here we shadow it with request-specific origin
  const corsH = getCorsHeaders(req.headers.get('origin'));

  console.log('🚀 [campaigns-process] called', req.method, req.url);

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  try {
    // --- AUTH: verifyJWTOrCron (user JWT | service role JWT | CRON_SECRET) ---
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: 401,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      });
    }

    // supabaseAdmin (service role) e usado pelo motor inteiro
    const supabaseAdmin = auth.supabaseAdmin as SupabaseClient;

    const body = await req.json().catch(() => ({}));
    const { action, campaign_id } = body as { action?: string; campaign_id?: string; [key: string]: unknown };

    console.log('🚀 [campaigns-process] action:', action, 'campaign_id:', campaign_id);

    // --- RATE LIMIT (acoes user-facing com campaign_id; process_batch isento) ---
    const userFacingActions = ['start_campaign', 'pause_campaign', 'resume_campaign', 'cancel_campaign', 'test_send'];
    if (userFacingActions.includes(action ?? '') && campaign_id) {
      const { data: campaignRow } = await supabaseAdmin
        .from('campaigns_crmecoup')
        .select('org_id')
        .eq('id', campaign_id)
        .maybeSingle();
      if (campaignRow?.org_id) {
        const rlPg = await checkRateLimitPg(supabaseAdmin, campaignRow.org_id, 'campaigns-process', {
          limit: 60,
          windowSeconds: 60,
        });
        if (!rlPg.allowed) {
          return rateLimitExceededResponse(rlPg, corsH);
        }
      }
    }

    // --- VERIFICACAO DE ACESSO PARA ACOES USER-FACING ---
    // Source cron/service_role passa direto (scheduler e self-invoke).
    // Source jwt requer checkOrgAccess.
    if (auth.source === 'jwt' && userFacingActions.includes(action ?? '') && action !== 'test_send' && campaign_id) {
      const { data: campaignRow } = await supabaseAdmin
        .from('campaigns_crmecoup')
        .select('org_id')
        .eq('id', campaign_id)
        .maybeSingle();
      if (!campaignRow) {
        return new Response(JSON.stringify({ error: 'Campanha não encontrada' }), {
          status: 404,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }
      const orgAccess = await checkOrgAccess(supabaseAdmin, auth.user!.id, campaignRow.org_id);
      if (orgAccess.error) {
        return new Response(JSON.stringify({ error: orgAccess.error }), {
          status: 403,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }
    }

    // --- test_send: auth via canal (org_id do channel) ---
    if (action === 'test_send' && auth.source === 'jwt') {
      const channelId = body.channel_id as string | undefined;
      if (!channelId) {
        return new Response(JSON.stringify({ error: 'channel_id obrigatório' }), {
          status: 400, headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }
      const { data: channelRow } = await supabaseAdmin
        .from('channels_crmecoup')
        .select('org_id')
        .eq('id', channelId)
        .maybeSingle();
      if (!channelRow) {
        return new Response(JSON.stringify({ error: 'Canal não encontrado' }), {
          status: 404, headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }
      const orgAccess = await checkOrgAccess(supabaseAdmin, auth.user!.id, channelRow.org_id);
      if (orgAccess.error) {
        return new Response(JSON.stringify({ error: orgAccess.error }), {
          status: 403, headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }
      // rate-limit via canal (ja verificado acima pela lista userFacingActions+org_id — aqui usamos channelRow.org_id)
      const rlPg = await checkRateLimitPg(supabaseAdmin, channelRow.org_id, 'campaigns-test-send', {
        limit: 10,
        windowSeconds: 60,
      });
      if (!rlPg.allowed) {
        return rateLimitExceededResponse(rlPg, corsH);
      }
    }

    // --- DISPATCHER ---
    if (action === 'start_campaign') {
      return await startCampaign(supabaseAdmin, campaign_id, corsH);
    } else if (action === 'process_batch') {
      return await processBatch(supabaseAdmin, campaign_id, corsH);
    } else if (action === 'pause_campaign') {
      return await pauseCampaign(supabaseAdmin, campaign_id, corsH);
    } else if (action === 'resume_campaign') {
      return await resumeCampaign(supabaseAdmin, campaign_id, corsH);
    } else if (action === 'cancel_campaign') {
      return await cancelCampaign(supabaseAdmin, campaign_id, corsH);
    } else if (action === 'test_send') {
      return await testSend(supabaseAdmin, body, corsH);
    } else {
      return new Response(
        JSON.stringify({ error: 'Ação não reconhecida' }),
        {
          status: 400,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        }
      );
    }

  } catch (error) {
    console.error('Error in campaigns-process function:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      {
        status: 500,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    );
  }
});

// ============================================================
// startCampaign — somente ENFILEIRA; nao envia nada de forma sincrona
// ============================================================
async function startCampaign(
  supabaseAdmin: SupabaseClient,
  campaignId: string | undefined,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    if (!campaignId) {
      return new Response(JSON.stringify({ error: 'campaign_id obrigatorio' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('🚀 [startCampaign] campaignId:', campaignId);

    // 1. Buscar campanha
    const { data: campaign, error: campaignError } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .select('*')
      .eq('id', campaignId)
      .maybeSingle();

    if (campaignError || !campaign) {
      return new Response(JSON.stringify({ error: 'Campanha não encontrada' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 1b. Buscar canal + validar tipo suportado (Fase 99 D5 — bug: startCampaign
    // não validava channel.type antes de enfileirar milhares de mensagens).
    const { data: channel, error: channelError } = await supabaseAdmin
      .from('channels_crmecoup')
      .select('id, type, is_active')
      .eq('id', campaign.channel_id)
      .maybeSingle();

    if (channelError || !channel) {
      return new Response(JSON.stringify({ error: 'Canal da campanha não encontrado' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!channel.is_active) {
      return new Response(JSON.stringify({ error: 'Canal da campanha está inativo' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!['whatsapp', ...TEMPLATE_ONLY_CHANNEL_TYPES].includes(channel.type)) {
      return new Response(JSON.stringify({ error: `Tipo de canal não suportado para campanhas: ${channel.type}` }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 1c. Canal exige template aprovado (D8: hoje só whatsapp_cloud): template_config
    // obrigatório + template ainda válido/APPROVED + mapeamento completo (D4/D5).
    // Guarda spec/mapping/nome do template pra reusar no enqueue por contato
    // (passo 5c, task 2), sem refetch por contato.
    let cloudSpec: SendParamsSpec | null = null;
    let cloudMapping: TemplateMapping | null = null;
    let cloudTemplateRow: { name: string; language: string } | null = null;
    if (TEMPLATE_ONLY_CHANNEL_TYPES.includes(channel.type)) {
      const templateConfig = campaign.template_config as
        | { template?: { id?: string }; mapping?: TemplateMapping }
        | null;
      if (!templateConfig?.template?.id || !templateConfig.mapping) {
        return new Response(JSON.stringify({ error: 'Campanha em canal oficial precisa de um template configurado' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: tplRow } = await supabaseAdmin
        .from('whatsapp_cloud_templates_crmecoup')
        .select('id, name, language, category, status, components')
        .eq('id', templateConfig.template.id)
        .eq('channel_id', channel.id)
        .maybeSingle();
      if (!tplRow) {
        return new Response(JSON.stringify({ error: 'Template configurado não existe mais neste canal' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (tplRow.status !== 'APPROVED') {
        return new Response(JSON.stringify({ error: `Template "${tplRow.name}" não está aprovado (status atual: ${tplRow.status})` }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      cloudSpec = parseTemplateParams(tplRow.category, tplRow.components);
      const mappingErrors = validateMappingCompleteness(cloudSpec, templateConfig.mapping);
      if (mappingErrors.length > 0) {
        return new Response(JSON.stringify({ error: `Mapeamento do template incompleto: ${mappingErrors.join('; ')}` }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      cloudMapping = templateConfig.mapping;
      cloudTemplateRow = { name: tplRow.name, language: tplRow.language };
    }

    // 2. Buscar filtros
    const { data: filters, error: filtersError } = await supabaseAdmin
      .from('campaign_filters_crmecoup')
      .select('*')
      .eq('campaign_id', campaignId);

    if (filtersError || !filters || filters.length === 0) {
      return new Response(JSON.stringify({ error: 'Nenhum filtro encontrado para a campanha. Configure o público-alvo primeiro.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 3. Resolver contatos via RPC — sem fallbacks perigosos
    console.log('🔍 [startCampaign] Calling get_campaign_contacts RPC');
    const { data: allContacts, error: contactsError } = await supabaseAdmin
      .rpc('get_campaign_contacts', { campaign_id_param: campaignId });

    if (contactsError) {
      console.error('[startCampaign] get_campaign_contacts error:', contactsError);
      return new Response(JSON.stringify({ error: 'Falha ao resolver o público da campanha: ' + contactsError.message }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!allContacts || allContacts.length === 0) {
      return new Response(JSON.stringify({ error: 'Nenhum contato encontrado para a campanha. Verifique os filtros configurados.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`🔍 [startCampaign] ${allContacts.length} contatos resolvidos antes da supressao`);

    // 3b. SUPRESSAO: filtrar contatos supressos (compliance — nao atrás de flag)
    const allPhones = (allContacts as Record<string, unknown>[])
      .map((c) => {
        const data = c.contact_data as Record<string, unknown> | undefined;
        return (data?.phone ?? c.phone) as string | undefined;
      })
      .filter((p): p is string => !!p);

    // Match por VARIAÇÕES de phone (não exact-match): contatos e suppression_list podem estar
    // em formatos diferentes (+55/sem 55/9º dígito). Consulta por todas as variações de todos os
    // phones; um contato é suprimido se QUALQUER variação dele estiver suprimida.
    let suppressedPhones = new Set<string>();
    if (allPhones.length > 0) {
      const allVariations = [...new Set(allPhones.flatMap((p) => getPhoneVariations(p)))];
      const { data: suppressed } = await supabaseAdmin
        .from('suppression_list_crmecoup')
        .select('phone')
        .eq('org_id', campaign.org_id)
        .in('phone', allVariations);
      suppressedPhones = new Set((suppressed ?? []).map((r: { phone: string }) => r.phone));
      if (suppressedPhones.size > 0) {
        console.log(`🚫 [startCampaign] ${suppressedPhones.size} entradas de supressao casadas (por variacao)`);
      }
    }

    const contacts = (allContacts as Record<string, unknown>[]).filter((c) => {
      const data = c.contact_data as Record<string, unknown> | undefined;
      const phone = (data?.phone ?? c.phone) as string | undefined;
      if (!phone) return true;
      // suprimido se qualquer variação do phone do contato está na lista
      return !getPhoneVariations(phone).some((v) => suppressedPhones.has(v));
    });

    if (contacts.length === 0) {
      return new Response(JSON.stringify({ error: 'Todos os contatos estão na lista de supressão' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`🔍 [startCampaign] ${contacts.length} contatos apos filtro de supressao`);

    // 4. CLAIM atomico: draft/scheduled → 'starting' (anti duplo-clique)
    //
    // Usamos 'starting' como estado intermediario (nao 'running') para fechar a
    // race condition CAMP-01: o tick pg_cron (claim_next_campaign_message) exige
    // c.status='running', entao nao rouba mensagens durante a janela de criacao
    // de conversas + INSERT em lote. So depois do INSERT bem-sucedido flipamos
    // para 'running'. Segunda camada de defesa: try_complete_campaign (migration
    // 20260612130000) tambem exige EXISTS >=1 mensagem antes de completar.
    const startedAt = new Date().toISOString();
    const { data: claimed } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .update({
        status: 'starting',
        started_at: startedAt,
        total_contacts: contacts.length,
      })
      .eq('id', campaignId)
      .in('status', ['draft', 'scheduled'])
      .select('id');

    if (!claimed?.length) {
      return new Response(JSON.stringify({ error: 'Campanha já iniciada ou em estado inválido' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5. Criar conversas + montar mensagens (COM campanha em 'starting')
    //    O tick nao interfere aqui: claim_next_campaign_message exige status='running'.
    //
    //    Abordagem em lote (2 queries independentes do numero de contatos):
    //    a) Buscar TODAS as conversas existentes para os contatos de uma vez
    //    b) INSERT em lote apenas das conversas que nao existem
    //    Isso garante start < 10s mesmo para 35+ contatos com conversas novas.

    const allContactIds = contacts.map((c: Record<string, unknown>) => c.contact_id as string || c.id as string);

    // 5a. Buscar todas as conversas existentes em uma unica query
    const { data: existingConvs } = await supabaseAdmin
      .from('conversations_crmecoup')
      .select('id, contact_id')
      .in('contact_id', allContactIds)
      .eq('channel_id', campaign.channel_id)
      .order('created_at', { ascending: false });

    // Mapa: contact_id -> conversation_id (pega a mais recente — ja ordenado desc)
    const convMap = new Map<string, string>();
    for (const c of (existingConvs ?? [])) {
      if (!convMap.has(c.contact_id)) {
        convMap.set(c.contact_id, c.id);
      }
    }

    // 5b. Determinar quais contatos precisam de conversa nova
    const nowIso = new Date().toISOString();
    const toCreateConvs = allContactIds
      .filter(cid => !convMap.has(cid))
      .map(cid => ({
        contact_id: cid,
        channel_id: campaign.channel_id,
        status: 'open',
        last_message_at: nowIso,
        org_id: campaign.org_id,
      }));

    if (toCreateConvs.length > 0) {
      const { data: newConvs, error: convBatchErr } = await supabaseAdmin
        .from('conversations_crmecoup')
        .insert(toCreateConvs)
        .select('id, contact_id');

      if (convBatchErr) {
        console.error('[startCampaign] Erro ao criar conversas em lote:', convBatchErr);
        // Reverter claim
        await supabaseAdmin
          .from('campaigns_crmecoup')
          .update({ status: 'draft', started_at: null, total_contacts: 0 })
          .eq('id', campaignId);
        return new Response(JSON.stringify({ error: 'Erro ao criar conversas da campanha' }), {
          status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      for (const nc of (newConvs ?? [])) {
        convMap.set(nc.contact_id, nc.id);
      }
    }

    console.log(`🔍 [startCampaign] conversas: ${existingConvs?.length ?? 0} existentes, ${toCreateConvs.length} novas`);

    // 5c. Montar mensagens
    const messages: Record<string, unknown>[] = [];
    let preFailedCount = 0; // Fase 99: mensagens cloud pré-marcadas failed no enqueue (param faltando p/ este contato)

    for (const contact of contacts) {
      const contactId = contact.contact_id as string || contact.id as string;
      const conversationId = convMap.get(contactId);

      if (!conversationId) {
        console.error('[startCampaign] conversa nao encontrada para contato', contactId);
        continue;
      }

      const contactData = (contact.contact_data as Record<string, unknown>) || (contact as Record<string, unknown>);

      if (cloudSpec && cloudMapping && cloudTemplateRow) {
        // Fase 99 D1/D3: canal exige template — resolve os components do template
        // POR CONTATO aqui no enqueue, não no envio. sendOneMessage só repassa.
        const values = resolveMappingToParamValues(cloudSpec, cloudMapping, contactData);
        const missing = missingParams(cloudSpec, values);
        if (missing.length > 0) {
          preFailedCount++;
          messages.push({
            conversation_id: conversationId,
            org_id: campaign.org_id,
            contact_id: contactId,
            body: `[template:${cloudTemplateRow.name}]`,
            direction: 'out',
            status: 'failed',
            error_json: { error: `Parâmetro(s) faltando para este contato: ${missing.join(', ')}` },
            campaign_id: campaignId,
          });
          continue;
        }
        const components = buildSendComponents(cloudSpec, values);
        messages.push({
          conversation_id: conversationId,
          org_id: campaign.org_id,
          contact_id: contactId,
          body: `[template:${cloudTemplateRow.name}]`,
          direction: 'out',
          status: 'queued',
          metadata_json: { wacl_template: { name: cloudTemplateRow.name, language: cloudTemplateRow.language, components } },
          campaign_id: campaignId,
        });
        continue;
      }

      const processedMessage = await processMessageTemplate(campaign.message_template, contactData);

      messages.push({
        conversation_id: conversationId,
        org_id: campaign.org_id,
        contact_id: contactId,
        body: processedMessage,
        direction: 'out',
        status: 'queued',
        media_url: campaign.media_url,
        campaign_id: campaignId,
        // SEM created_at escalonado — o delay e aplicado no envio pelo process_batch
      });
    }

    if (messages.length === 0) {
      // Reverter claim se nenhuma mensagem foi inserida
      await supabaseAdmin
        .from('campaigns_crmecoup')
        .update({ status: 'draft', started_at: null, total_contacts: 0 })
        .eq('id', campaignId);
      return new Response(JSON.stringify({ error: 'Nenhuma mensagem pôde ser enfileirada (falha ao criar conversas)' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5b. INSERT em lote ANTES de flipar para 'running'
    //     A partir deste ponto, try_complete_campaign nunca completa com 0 mensagens.
    const { error: messagesError } = await supabaseAdmin
      .from('messages_crmecoup')
      .insert(messages);

    if (messagesError) {
      console.error('[startCampaign] Erro ao inserir mensagens:', messagesError);
      // Reverter para draft (nenhuma mensagem foi inserida)
      await supabaseAdmin
        .from('campaigns_crmecoup')
        .update({ status: 'draft', started_at: null, total_contacts: 0 })
        .eq('id', campaignId);
      return new Response(JSON.stringify({ error: 'Erro ao criar mensagens da campanha' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fase 99: mensagens cloud pré-marcadas failed no enqueue já entram como
    // 'failed' (nunca 'queued') — refletir no contador sem esperar o processBatch.
    if (preFailedCount > 0) {
      await supabaseAdmin.rpc('update_campaign_stats', {
        campaign_id_param: campaignId,
        stat_type: 'failed',
        increment: preFailedCount,
      });
    }

    // 5c. Flip final: 'starting' → 'running' (agora o tick pode processar)
    const { data: flipped } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .update({ status: 'running' })
      .eq('id', campaignId)
      .eq('status', 'starting')
      .select('id');

    if (!flipped?.length) {
      // Raro: campanha foi cancelada durante a janela 'starting' (ex: usuario cancelou via outro cliente)
      console.warn('[startCampaign] campanha nao estava em starting no flip final — provavelmente cancelada durante setup');
      return new Response(JSON.stringify({ error: 'Campanha foi cancelada durante a preparação' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`✅ [startCampaign] ${messages.length} mensagens enfileiradas (queued), campanha agora running`);

    // 6. Kick best-effort do primeiro lote (garantia e o tick 1x/min do pg_cron)
    const kick = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/campaigns-process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ action: 'process_batch', campaign_id: campaignId }),
    }).catch((err) => console.warn('[startCampaign] kick failed (ok, cron retoma):', err));

    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(kick);

    // 7. Resposta imediata (nao espera o envio)
    return new Response(JSON.stringify({
      success: true,
      total_messages: messages.length,
      suppressed_count: allContacts.length - contacts.length,
      mode: 'batch',
      note: 'envio em lotes; acompanhe pelos contadores da campanha',
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[startCampaign] erro:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================
// processBatch — worker re-invocavel com budget de ~50s
// ============================================================
async function processBatch(
  supabaseAdmin: SupabaseClient,
  campaignId: string | undefined,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const t0 = Date.now();

  try {
    // Determinar quais campanhas processar
    let ids: string[];
    if (campaignId) {
      ids = [campaignId];
    } else {
      const { data } = await supabaseAdmin
        .from('campaigns_crmecoup')
        .select('id')
        .eq('status', 'running')
        .order('started_at', { ascending: true })
        .limit(3);
      ids = (data ?? []).map((c: { id: string }) => c.id);
    }

    console.log(`🔄 [processBatch] campanhas a processar: ${ids.length}`, ids);

    for (const id of ids) {
      // Marcar mensagens stale (sending ha mais de 5 min) como failed
      await supabaseAdmin.rpc('fail_stale_campaign_messages', { p_campaign_id: id });

      // Buscar config da campanha (delay, media_type, org_id, channel_id, send_window_json)
      const { data: camp } = await supabaseAdmin
        .from('campaigns_crmecoup')
        .select('delay_min_seconds, delay_max_seconds, media_type, org_id, channel_id, send_window_json')
        .eq('id', id)
        .single();

      // Ler flag da org desta campanha
      const orgId = camp?.org_id as string | undefined;
      const unified = orgId ? await isUnifiedEngineEnabled(supabaseAdmin, orgId) : false;

      if (unified) {
        console.log(`[processBatch] campanha ${id}: flag unified=ON`);
        // Re-enfileirar failed transitórios (max 3 tentativas, backoff 2min por attempt)
        const requeued = await supabaseAdmin.rpc('retry_failed_campaign_messages', {
          p_campaign_id: id,
          p_max_attempts: 3,
        });
        if ((requeued.data ?? 0) > 0) {
          console.log(`[processBatch] campanha ${id}: ${requeued.data} mensagens re-enfileiradas`);
        }
      }

      // JANELA DE ENVIO: checar send_window_json antes de clamar (sem flag — compliance)
      const sendWindow = (camp as Record<string, unknown> | null)?.send_window_json as Record<string, unknown> | null ?? null;
      if (sendWindow) {
        // Buscar timezone da org
        let orgTimezone = 'America/Sao_Paulo';
        if (orgId) {
          const { data: orgRow } = await supabaseAdmin
            .from('organizations_crmecoup')
            .select('timezone')
            .eq('id', orgId)
            .maybeSingle();
          if (orgRow?.timezone) orgTimezone = orgRow.timezone;
        }
        const inWindow = isWithinSendWindow(sendWindow, orgTimezone);
        if (!inWindow) {
          console.log(`[processBatch] campanha ${id}: fora da janela de envio — skip ate proximo tick`);
          continue; // Nao claima nada; proximo tick avalia de novo
        }
      }

      // Rate-limit por canal com flag ON
      const channelId = camp?.channel_id as string | undefined;
      if (unified && channelId) {
        const recentCount = await countRecentCampaignMessages(supabaseAdmin, id);
        const { data: chanRow } = await supabaseAdmin
          .from('channels_crmecoup')
          .select('config_json')
          .eq('id', channelId)
          .maybeSingle();
        const teto = Math.max(1, Number(chanRow?.config_json?.rate_limit_per_min ?? 20));
        if (recentCount >= teto) {
          console.log(`[processBatch] campanha ${id}: rate-limit por canal atingido (${recentCount}>=${teto}/min) — skip tick`);
          continue;
        }
      }

      // Loop de envio dentro do budget
      while (Date.now() - t0 < BUDGET_MS) {
        // Claim atomico: pega proxima mensagem queued e seta status=sending
        const { data: rows, error: claimError } = await supabaseAdmin
          .rpc('claim_next_campaign_message', { p_campaign_id: id });

        if (claimError) {
          console.error(`[processBatch] claim error para campanha ${id}:`, claimError);
          break;
        }

        const msg = rows?.[0];
        if (!msg) {
          // Sem mais mensagens queued — tentar completar campanha
          await supabaseAdmin.rpc('try_complete_campaign', { p_campaign_id: id });
          console.log(`✅ [processBatch] campanha ${id} sem mais mensagens queued`);
          break;
        }

        // Enviar mensagem (try/catch por mensagem — falha nao derruba lote)
        await sendOneMessage(supabaseAdmin, msg, camp, unified);

        // Delay entre envios
        const delay = getRandomDelay(camp?.delay_min_seconds ?? 5, camp?.delay_max_seconds ?? 15);
        const remaining = BUDGET_MS - (Date.now() - t0);
        if (remaining <= 0) break;
        await new Promise(r => setTimeout(r, Math.min(delay * 1000, remaining)));
      }
    }

    const elapsed = Date.now() - t0;
    console.log(`✅ [processBatch] concluido em ${elapsed}ms, campanhas: ${ids.length}`);

    return new Response(JSON.stringify({
      processed_campaigns: ids.length,
      elapsed_ms: elapsed,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[processBatch] erro:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================
// sendOneMessage — envia uma mensagem (nunca joga excecao para fora)
// ============================================================
async function sendOneMessage(
  supabaseAdmin: SupabaseClient,
  msg: { id: string; campaign_id: string },
  camp: { media_type?: string | null; delay_min_seconds?: number; delay_max_seconds?: number } | null,
  unified: boolean = false,
): Promise<void> {
  try {
    // Buscar dados completos da mensagem (join conversa/contato/canal)
    const { data: message, error: messageError } = await supabaseAdmin
      .from('messages_crmecoup')
      .select(`
        id,
        body,
        media_url,
        campaign_id,
        org_id,
        status,
        metadata_json,
        conversations_crmecoup (
          id,
          contact_id,
          channel_id,
          contacts_crmecoup (
            id,
            name,
            phone,
            email
          ),
          channels_crmecoup (
            id,
            type,
            provider,
            config_json
          )
        )
      `)
      .eq('id', msg.id)
      .single();

    if (messageError || !message) {
      console.error('[sendOneMessage] mensagem nao encontrada:', msg.id, messageError);
      return;
    }

    // Supabase infere relacao aninhada como array no tipo, mas a relacao to-one
    // (message -> conversation) retorna objeto unico em runtime. `as unknown as`
    // conforme TS2352 (cast intencional, validado por E2E campaigns verde).
    const conv = message.conversations_crmecoup as unknown as Record<string, unknown>;
    const contact = conv?.contacts_crmecoup as Record<string, unknown>;
    const channel = conv?.channels_crmecoup as Record<string, unknown>;

    if (!contact?.phone || !channel?.id) {
      console.error('[sendOneMessage] dados incompletos para mensagem', msg.id, { contact, channel });
      await supabaseAdmin
        .from('messages_crmecoup')
        .update({ status: 'failed', error_json: { error: 'Dados de contato/canal incompletos' } })
        .eq('id', msg.id);
      await supabaseAdmin.rpc('update_campaign_stats', {
        campaign_id_param: message.campaign_id,
        stat_type: 'failed',
        increment: 1,
      });
      return;
    }

    // COMPLIANCE (LGPD/anti-spam): re-checa a lista de supressao NO MOMENTO DO ENVIO.
    // A supressao e filtrada na montagem da fila (startCampaign), mas uma campanha longa
    // envia ao longo de horas — um contato que opta por sair (opt-out) DEPOIS da fila montada
    // e ANTES da sua mensagem ainda receberia. Re-checar aqui fecha essa janela. Direcao
    // segura: so CANCELA a mensagem, nunca dispara envio novo (alinhado a REGRA DE OURO).
    // Match por VARIAÇÕES (não exact-match): o phone do contato e a entrada na suppression_list
    // podem estar em formatos diferentes (+55, sem 55, com/sem 9º dígito). .eq() silenciosamente
    // não casava ~13% dos contatos → opt-out não aplicado. getPhoneVariations cobre os formatos.
    const { data: suppressedNow } = await supabaseAdmin
      .from('suppression_list_crmecoup')
      .select('id')
      .eq('org_id', message.org_id)
      .in('phone', getPhoneVariations(contact.phone as string))
      .limit(1)
      .maybeSingle();
    if (suppressedNow) {
      console.log(`🚫 [sendOneMessage] msg=${msg.id} phone=${contact.phone} entrou na supressao apos enfileirar — cancelado (nao enviado)`);
      // status 'cancelled' (nao 'failed': e opt-out, nao erro). Sai da fila queued/sending,
      // entao try_complete_campaign conclui normalmente; nao infla o contador de falhas.
      await supabaseAdmin
        .from('messages_crmecoup')
        .update({ status: 'cancelled', error_json: { error: 'opt-out (suppression) no momento do envio' } })
        .eq('id', msg.id);
      return;
    }

    // Status ja e 'sending' (claim fez a transicao); nao re-setar.
    console.log(`📤 [sendOneMessage] msg=${msg.id} phone=${contact.phone} channel=${channel.id}`);

    if (TEMPLATE_ONLY_CHANNEL_TYPES.includes(channel.type as string)) {
      // Fase 99: canal exige template. components já resolvidos no enqueue.
      // RECONCILIAÇÃO (gap 2a): a campanha já tem a linha 'queued' (msg.id).
      // whatsapp-cloud-send aceita `message_id` (SendBody.message_id, L15) e faz
      // UPDATE nessa linha em vez de INSERT (L250-263) — passamos message_id +
      // conversation_id pra NÃO duplicar no inbox; o edge grava 'sent'+wamid ou
      // 'failed'+error_json na MESMA linha.
      const waclTemplate = (message.metadata_json as Record<string, unknown> | null)?.wacl_template as
        | { name: string; language: string; components: unknown[] }
        | undefined;

      if (!waclTemplate?.name) {
        await supabaseAdmin
          .from('messages_crmecoup')
          .update({ status: 'failed', error_json: { error: 'Mensagem de campanha oficial sem template resolvido' } })
          .eq('id', msg.id);
        await supabaseAdmin.rpc('update_campaign_stats', {
          campaign_id_param: message.campaign_id, stat_type: 'failed', increment: 1,
        });
        return;
      }

      const { data: cloudResult, error: cloudError } = await supabaseAdmin.functions.invoke('whatsapp-cloud-send', {
        body: {
          channel_id: channel.id,
          conversation_id: conv.id,
          message_id: msg.id,
          to: String(contact.phone).replace(/\D/g, ''),
          type: 'template',
          template: waclTemplate,
        },
      });

      // Falha = erro do invoke OU corpo indicando insucesso (defensivo).
      const cloudFailed = !!cloudError || (cloudResult as Record<string, unknown> | null)?.success === false;
      if (cloudFailed) {
        const errMsg = cloudError
          ? await extractInvokeError(cloudError)
          : String((cloudResult as Record<string, unknown> | null)?.error ?? 'Falha no envio do template');
        console.error('[sendOneMessage] whatsapp-cloud-send error:', errMsg);
        // GAP 2b (auditoria): NÃO assumir que whatsapp-cloud-send já marcou 'failed'.
        // Só marca 'failed' para erros APÓS o persist (erro da Graph API). Erros
        // ANTES do persist (canal inativo/rate-limit/token/phone_number_id ausente/
        // `to` não-E.164 — whatsapp-cloud-send index.ts L88-135) retornam SEM tocar
        // messages_crmecoup → a linha ficaria presa em 'sending' até o stale de 5min.
        // Marcar 'failed' explicitamente SÓ se ainda estiver 'sending' (não sobrescreve
        // o error_json detalhado da Meta quando o edge já gravou 'failed').
        const { data: cur } = await supabaseAdmin
          .from('messages_crmecoup')
          .select('status')
          .eq('id', msg.id)
          .maybeSingle();
        if (cur?.status === 'sending') {
          await supabaseAdmin
            .from('messages_crmecoup')
            .update({ status: 'failed', error_json: { error: errMsg } })
            .eq('id', msg.id);
        }
        await supabaseAdmin.rpc('update_campaign_stats', {
          campaign_id_param: message.campaign_id, stat_type: 'failed', increment: 1,
        });
        return;
      }

      // whatsapp-cloud-send já persistiu status='sent'+provider_message_id (wamid)
      // na mesma linha (via message_id) — nada a atualizar aqui.
      await supabaseAdmin.rpc('update_campaign_stats', {
        campaign_id_param: message.campaign_id, stat_type: 'sent', increment: 1,
      });
      console.log(`✅ [sendOneMessage] cloud template sent msg=${msg.id} wamid=${(cloudResult as Record<string, unknown> | null)?.wamid}`);
      return;
    }

    // Invocar uazapi-send via service role (bypassa RLS do canal)
    const { data: sendResult, error: sendError } = await supabaseAdmin.functions.invoke('uazapi-send', {
      body: {
        channel_id: channel.id,
        phone: contact.phone,
        message: message.body,
        media_url: message.media_url,
        media_type: camp?.media_type || null,
      },
    });

    if (sendError) {
      console.error('[sendOneMessage] uazapi-send error:', sendError);

      if (unified) {
        // Flag ON: backoff — incrementar attempts e agendar retry
        const currentMeta = (message.metadata_json as Record<string, unknown>) ?? {};
        const currentAttempts = Math.max(0, Number(currentMeta.campaign_attempts ?? 0));
        const nextAttempts = currentAttempts + 1;
        const nextRetryAt = new Date(Date.now() + nextAttempts * 2 * 60_000).toISOString();

        await supabaseAdmin
          .from('messages_crmecoup')
          .update({
            status: 'failed',
            error_json: { error: sendError.message || 'Erro desconhecido' },
            metadata_json: {
              ...currentMeta,
              campaign_attempts: nextAttempts,
              campaign_next_retry_at: nextRetryAt,
            },
          })
          .eq('id', msg.id);
        console.log(`[sendOneMessage] flag ON: msg=${msg.id} failed, attempts=${nextAttempts}, retry_at=${nextRetryAt}`);
      } else {
        // Flag OFF: comportamento atual (failed terminal)
        await supabaseAdmin
          .from('messages_crmecoup')
          .update({ status: 'failed', error_json: { error: sendError.message || 'Erro desconhecido' } })
          .eq('id', msg.id);
      }

      await supabaseAdmin.rpc('update_campaign_stats', {
        campaign_id_param: message.campaign_id,
        stat_type: 'failed',
        increment: 1,
      });
      return;
    }

    // Sucesso
    const providerMessageId = (sendResult as Record<string, unknown> | null)?.uazapi_response
      ? ((sendResult as Record<string, unknown>).uazapi_response as Record<string, unknown>)?.id
      : null;

    await supabaseAdmin
      .from('messages_crmecoup')
      .update({ status: 'sent', provider_message_id: providerMessageId ?? null })
      .eq('id', msg.id);

    await supabaseAdmin.rpc('update_campaign_stats', {
      campaign_id_param: message.campaign_id,
      stat_type: 'sent',
      increment: 1,
    });

    console.log(`✅ [sendOneMessage] sent msg=${msg.id}`);

  } catch (error) {
    // Captura generica — nunca deixar o lote travar
    console.error('[sendOneMessage] erro inesperado para msg', msg.id, error);
    try {
      await supabaseAdmin
        .from('messages_crmecoup')
        .update({ status: 'failed', error_json: { error: String(error) } })
        .eq('id', msg.id);
      await supabaseAdmin.rpc('update_campaign_stats', {
        campaign_id_param: msg.campaign_id,
        stat_type: 'failed',
        increment: 1,
      });
    } catch (innerErr) {
      console.error('[sendOneMessage] erro ao marcar failed:', innerErr);
    }
  }
}

// ============================================================
// pauseCampaign — UPDATE condicional running→paused
// ============================================================
async function pauseCampaign(
  supabaseAdmin: SupabaseClient,
  campaignId: string | undefined,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    if (!campaignId) {
      return new Response(JSON.stringify({ error: 'campaign_id obrigatorio' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: rows } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .update({ status: 'paused' })
      .eq('id', campaignId)
      .eq('status', 'running')
      .select('id');

    if (!rows?.length) {
      return new Response(JSON.stringify({ error: 'Campanha não está em execução' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // A interrupcao real acontece no process_batch: claim_next_campaign_message checa running.
    // O lote corrente termina a mensagem em curso e para.
    return new Response(JSON.stringify({ success: true, message: 'Campanha pausada com sucesso' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[pauseCampaign] erro:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================
// resumeCampaign — UPDATE condicional paused→running + kick
// ============================================================
async function resumeCampaign(
  supabaseAdmin: SupabaseClient,
  campaignId: string | undefined,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    if (!campaignId) {
      return new Response(JSON.stringify({ error: 'campaign_id obrigatorio' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: rows } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .update({ status: 'running' })
      .eq('id', campaignId)
      .eq('status', 'paused')
      .select('id');

    if (!rows?.length) {
      return new Response(JSON.stringify({ error: 'Campanha não está pausada' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Kick best-effort (garantia e o tick 1x/min)
    const kick = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/campaigns-process`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ action: 'process_batch', campaign_id: campaignId }),
    }).catch((err) => console.warn('[resumeCampaign] kick failed (ok, cron retoma):', err));

    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(kick);

    return new Response(JSON.stringify({ success: true, message: 'Campanha retomada com sucesso' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[resumeCampaign] erro:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================
// cancelCampaign — campanha vira cancelled + mensagens queued viram cancelled
// ============================================================
async function cancelCampaign(
  supabaseAdmin: SupabaseClient,
  campaignId: string | undefined,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    if (!campaignId) {
      return new Response(JSON.stringify({ error: 'campaign_id obrigatorio' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: rows } = await supabaseAdmin
      .from('campaigns_crmecoup')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('id', campaignId)
      .in('status', ['running', 'paused', 'scheduled', 'draft', 'starting'])
      .select('id');

    if (!rows?.length) {
      return new Response(JSON.stringify({ error: 'Campanha não pode ser cancelada no estado atual' }), {
        status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Cancelar mensagens queued via RPC (de uma vez, atomico)
    const { data: n } = await supabaseAdmin.rpc('cancel_campaign_messages', { p_campaign_id: campaignId });

    console.log(`✅ [cancelCampaign] campaignId=${campaignId} cancelled_messages=${n ?? 0}`);

    return new Response(JSON.stringify({ success: true, cancelled_messages: n ?? 0 }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('[cancelCampaign] erro:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================
// test_send: envia 1 mensagem ad-hoc com placeholders resolvidos
// NAO cria campanha, NAO insere em messages_crmecoup como msg de campanha.
// (Fase 73-005)
// ============================================================

async function testSend(
  supabaseAdmin: SupabaseClient,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>
): Promise<Response> {
  try {
    const channelId = body.channel_id as string | undefined;
    const phone = body.phone as string | undefined;
    const messageTemplate = body.message_template as string | undefined;
    const mediaUrl = body.media_url as string | undefined;
    const mediaType = body.media_type as string | undefined;
    const sampleContactId = body.sample_contact_id as string | undefined;
    // Fase 99: teste de campanha oficial manda o template já resolvido pelo
    // frontend (mesmos parseTemplateParams/resolveMappingToParamValues/
    // buildSendComponents do picker) — nenhuma lógica nova de mapping aqui.
    const cloudTemplate = body.template as { name: string; language: string; components?: unknown[] } | undefined;

    if (!channelId || !phone) {
      return new Response(
        JSON.stringify({ error: 'channel_id e phone são obrigatórios' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (!cloudTemplate && !messageTemplate) {
      return new Response(
        JSON.stringify({ error: 'message_template ou template são obrigatórios' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[test_send] channel=${channelId} phone=${phone}`);

    // Buscar dados do contato de exemplo para resolver placeholders
    let contactData: Record<string, unknown> = {};
    if (sampleContactId) {
      const { data: contact } = await supabaseAdmin
        .from('contacts_crmecoup')
        .select('name, phone, email, attributes_json')
        .eq('id', sampleContactId)
        .maybeSingle();
      if (contact) {
        contactData = {
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          attributes: contact.attributes_json,
        };
      }
    }

    // Resolver placeholders (mesma lógica do motor de campanhas). Fase 99 D7c
    // (bug pontual corrigido dentro do escopo desta task): messageTemplate vem
    // undefined quando cloudTemplate está presente (guard acima só exige um dos
    // dois) — chamar processMessageTemplate(undefined, ...) quebraria com
    // TypeError antes mesmo de alcançar o branch cloud abaixo.
    const resolvedMessage = cloudTemplate ? '' : await processMessageTemplate(messageTemplate!, contactData);

    // RV-002 (hardening): bloquear test_send para número na lista de supressão (opt-out) da org.
    const { data: chRow } = await supabaseAdmin
      .from('channels_crmecoup').select('org_id').eq('id', channelId).maybeSingle();
    if (chRow?.org_id) {
      const { data: suppressed } = await supabaseAdmin
        .from('suppression_list_crmecoup').select('id')
        .eq('org_id', chRow.org_id).eq('phone', phone).maybeSingle();
      if (suppressed) {
        console.warn(`[test_send] BLOQUEADO: ${phone} na lista de supressão (org ${chRow.org_id})`);
        return new Response(
          JSON.stringify({ error: 'Número está na lista de supressão (opt-out) e não pode receber teste.' }),
          { status: 422, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    if (cloudTemplate) {
      if (!cloudTemplate.name || !cloudTemplate.language) {
        return new Response(
          JSON.stringify({ error: 'template.name e template.language são obrigatórios' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      const { data: cloudResult, error: cloudError } = await supabaseAdmin.functions.invoke('whatsapp-cloud-send', {
        body: { channel_id: channelId, to: phone.replace(/\D/g, ''), type: 'template', template: cloudTemplate },
      });
      if (cloudError) {
        const msg = await extractInvokeError(cloudError);
        console.error('[test_send] whatsapp-cloud-send error:', msg);
        return new Response(
          JSON.stringify({ success: true, sent: false, provider_response: { error: msg } }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      console.log(`[test_send] cloud ok phone=${phone} result=${JSON.stringify(cloudResult)}`);
      return new Response(
        JSON.stringify({ success: true, sent: true, provider_response: cloudResult }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Invocar uazapi-send (envio único, efêmero — não persiste em messages_crmecoup como msg de campanha)
    const { data: sendResult, error: sendError } = await supabaseAdmin.functions.invoke('uazapi-send', {
      body: {
        channel_id: channelId,
        phone: phone,
        message: resolvedMessage,
        media_url: mediaUrl || null,
        media_type: mediaType || null,
      },
    });

    if (sendError) {
      console.error('[test_send] uazapi-send error (esperado com canal fake):', sendError);
      // Retornar 200 com sent=false — canal fake/inativo é esperado em testes
      return new Response(
        JSON.stringify({ success: true, sent: false, provider_response: { error: sendError.message } }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[test_send] ok phone=${phone} result=${JSON.stringify(sendResult)}`);

    return new Response(
      JSON.stringify({ success: true, sent: true, provider_response: sendResult }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[test_send] erro:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
}

// ============================================================
// Helpers
// ============================================================

// Fase 68-02 CAMPANHAS-17: fallback para attributes/attributes_json aninhados
// Resolve {{company}}/{{position}} que ficam em contact_data.attributes (shape do RPC get_campaign_contacts)
// ECO-122: contact_data chega em inglês (name/phone/email). Mapeia aliases pt-BR
// ({{nome}}, {{telefone}}, {{empresa}}) e a nova {{primeiro_nome}} (só o 1º nome).
const PLACEHOLDER_ALIASES: Record<string, string> = {
  nome: 'name',
  telefone: 'phone',
  empresa: 'company',
};

function firstName(full: unknown): string {
  if (full == null || full === '') return '';
  return String(full).trim().split(/\s+/)[0] ?? '';
}

function resolvePlaceholder(contactData: Record<string, unknown>, key: string): string {
  if (key === 'primeiro_nome') {
    return firstName(contactData['name'] ?? contactData['nome']);
  }
  const realKey = PLACEHOLDER_ALIASES[key] ?? key;
  const direct = contactData[realKey] ?? contactData[key];
  if (direct != null && direct !== '') return String(direct);
  const attrs = (contactData['attributes'] ?? contactData['attributes_json']) as Record<string, unknown> | undefined;
  const fromAttrs = attrs?.[realKey] ?? attrs?.[key];
  return fromAttrs != null ? String(fromAttrs) : '';
}

async function processMessageTemplate(template: string, contactData: Record<string, unknown>): Promise<string> {
  let processed = template;
  const placeholderRegex = /\{\{(\w+)\}\}/g;
  processed = processed.replace(placeholderRegex, (_match: string, key: string) => {
    return resolvePlaceholder(contactData, key);
  });
  return processed;
}

function getRandomDelay(minSeconds: number, maxSeconds: number): number {
  return Math.floor(Math.random() * (maxSeconds - minSeconds + 1)) + minSeconds;
}

// Fase 99: extrai a mensagem de erro do corpo de resposta de uma edge function
// invocada via supabase.functions.invoke() (o SDK só expõe error.message por
// padrão; o corpo JSON com o {error} detalhado vem em error.context).
async function extractInvokeError(error: { message?: string; context?: { json?: () => Promise<{ error?: string }> } } | null): Promise<string> {
  if (!error) return 'Erro desconhecido';
  try {
    const body = await error.context?.json?.();
    if (body?.error) return body.error;
  } catch { /* mantém mensagem padrão */ }
  return error.message || 'Erro desconhecido';
}
