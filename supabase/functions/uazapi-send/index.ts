/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { validateUrl, SsrfError } from '../_shared/validate-url.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getUazToken } from '../_shared/uaz-channel.ts';

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: req.headers.get('Authorization')! },
        },
      }
    );

    // Parse body defensively — return 400 on invalid JSON instead of 500
    let parsedBody: Record<string, unknown> = {};
    try {
      const text = await req.text();
      if (!text || text.trim().length === 0) {
        return new Response(
          JSON.stringify({ error: 'Corpo da requisicao vazio. Envie JSON com channel_id, phone, message.' }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }
      parsedBody = JSON.parse(text);
    } catch (parseErr) {
      return new Response(
        JSON.stringify({
          error: 'JSON invalido no corpo da requisicao',
          details: parseErr instanceof Error ? parseErr.message : 'parse error',
        }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const { channel_id, phone, message, media_url, media_type, reply_to_id, forward } = parsedBody as {
      channel_id?: string;
      phone?: string;
      message?: string;
      media_url?: string;
      media_type?: string;
      reply_to_id?: string; // UUID local da mensagem a responder
      forward?: boolean;
    };

    // Fail-fast: validate required fields before hitting the DB
    if (!channel_id || !phone) {
      return new Response(
        JSON.stringify({
          error: 'Campos obrigatorios: channel_id, phone',
          received: { channel_id: !!channel_id, phone: !!phone },
        }),
        { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    console.log('UazAPI Send - Received request:', {
      channel_id,
      phone,
      hasMessage: !!message,
      hasMedia: !!(media_url && media_type)
    });

    // Get channel configuration
    const { data: channel, error: channelError } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('id', channel_id)
      .eq('type', 'whatsapp')
      .eq('provider', 'UazAPI')
      .eq('is_active', true)
      .single();

    if (channelError || !channel) {
      console.error('Channel not found or error:', channelError);
      return new Response(
        JSON.stringify({ error: 'Canal não encontrado ou inativo' }),
        {
          status: 404,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        }
      );
    }

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // uazapi-send precisa de throughput alto para campanhas; limite permissivo.
    // org_id vem do channel (RLS garantiu que user pertence a esta org).
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } }
    );

    // SEC-04 (auditoria fatia2): defense-in-depth. A RLS já restringe o fetch do
    // canal à org do usuário, mas confirmamos EXPLICITAMENTE o acesso (espelha
    // whatsapp-cloud-send). SÓ para chamadas JWT de usuário; chamadas internas
    // (service_role, ex: ai-function-executor) têm source 'service_role'/user null
    // → pulam o check (o channel_id já vem de fonte org-scoped). Não quebra o
    // auto-envio da IA.
    const auth = await verifyJWTOrCron(req).catch((e) => {
      console.warn('SEC-04: verifyJWTOrCron lançou, pulando org-check (RLS segue como barreira):', e);
      return null;
    });
    if (auth && !auth.error && auth.source === 'jwt' && auth.user && auth.supabaseAdmin) {
      const orgCheck = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, channel.org_id);
      if (orgCheck.error) {
        return new Response(JSON.stringify({ error: 'Sem acesso a este canal' }), {
          status: 403,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        });
      }
    }

    const rlPg = await checkRateLimitPg(supabaseAdmin, channel.org_id, 'uazapi-send', {
      limit: 300,
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    const config = channel.config_json;
    const { base_url } = config;
    const token = await getUazToken(channel); // Fase 82-01: tolerante a token_encrypted/legado

    console.log('Channel configuration:', { 
      hasToken: !!token, 
      hasBaseUrl: !!base_url
    });

    if (!token || !base_url) {
      console.error('Missing configuration:', { token: !!token, base_url: !!base_url, config: config });
      return new Response(JSON.stringify({
        error: 'Configuração do canal incompleta',
        details: {
          token: token ? 'OK' : 'MISSING',
          base_url: base_url ? 'OK' : 'MISSING'
        }
      }), {
        status: 400,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
    }

    // SEC-01 (auditoria fatia2): valida base_url contra SSRF antes de qualquer fetch.
    // base_url vem de channels_crmecoup.config_json (banco); sem guard, um admin
    // comprometido poderia apontar para metadata interna (169.254.169.254) ou rede
    // privada e fazer a Edge Function buscar recursos internos.
    try {
      validateUrl(String(base_url));
    } catch (e) {
      if (e instanceof SsrfError) {
        return new Response(JSON.stringify({ error: `base_url bloqueada: ${e.message}` }), {
          status: 400,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        });
      }
      throw e;
    }

    // Clean phone number (remove non-digits and WhatsApp JID suffixes)
    const cleanPhone = phone.replace(/@.*$/, '').replace(/\D/g, '');

    // Validate phone number length (E.164: max 15 digits, min 10 for BR)
    if (cleanPhone.length > 15 || cleanPhone.length < 8) {
      console.error('Invalid phone number length:', {
        original: phone,
        cleaned: cleanPhone,
        length: cleanPhone.length
      });
      return new Response(JSON.stringify({
        error: 'Numero de telefone invalido',
        details: `O numero "${phone}" tem ${cleanPhone.length} digitos, o que nao e um numero de telefone valido. Numeros brasileiros devem ter entre 12-13 digitos (com codigo do pais 55). Isso pode indicar que o contato foi criado com um identificador interno do WhatsApp (LID) em vez de um numero de telefone real.`,
        phone: phone,
        processed_phone: cleanPhone,
        suggestions: [
          'Edite o contato e corrija o numero de telefone manualmente',
          'Verifique se o contato foi criado corretamente pelo webhook',
          'Numeros brasileiros validos: 5521999999999 (13 digitos)'
        ]
      }), {
        status: 400,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
    }

    // Ensure E.164 with default country code BR (55) — but ONLY for numbers that
    // are plausibly a *bare Brazilian local* number. International numbers that
    // already carry their country code (e.g. Spain 34XXXXXXXXX, 11 digits) must
    // NOT get 55 prepended, or they turn into a non-existent BR number and the
    // send silently fails. See docs/fix international phone normalization.
    //
    // Heuristic (a bare BR local is one of):
    //   - 11 digits with mobile 9th-digit:  DDD(2) + 9 + 8 digits  → /^\d{2}9\d{8}$/
    //   - 10 digits (DDD + 8-digit landline): /^\d{10}$/
    // Anything else that isn't already a 55-prefixed 12-15 digit BR number is
    // assumed to already be a full international number and is left untouched.
    let e164 = cleanPhone;
    if (!(/^\d{12,15}$/.test(e164) && e164.startsWith('55'))) {
      const isBrMobileLocal = /^\d{2}9\d{8}$/.test(e164); // 11 dig, 3rd char '9'
      const isBrLandlineLocal = /^\d{10}$/.test(e164);    // 10 dig
      if (isBrMobileLocal || isBrLandlineLocal) {
        e164 = `55${e164}`;
      }
    }

    console.log('Phone processing:', { original: phone, cleaned: cleanPhone, e164 });

    // Fase 5: hidratar replyid (provider_message_id) a partir de reply_to_id local
    let replyProviderId: string | null = null;
    if (reply_to_id) {
      const { data: replyMsg } = await supabaseClient
        .from('messages_crmecoup')
        .select('provider_message_id')
        .eq('id', reply_to_id)
        .maybeSingle();
      if (replyMsg?.provider_message_id) {
        replyProviderId = replyMsg.provider_message_id;
        console.log('Reply target resolved:', { reply_to_id, replyProviderId });
      } else {
        console.warn('Reply target has no provider_message_id — sending without quote');
      }
    }

    // Fase 76-07: mensagens interativas (botões/listas). Quando `interactive` vem no body,
    // usa o endpoint /send/menu do uazapi. Backward-compat: sem `interactive`, text/media igual.
    const interactive = (parsedBody as { interactive?: { type: 'button' | 'list'; text: string; footer?: string; choices: unknown[] } }).interactive;

    // Determine if sending media or text
    const isMediaMessage = media_url && media_type;
    const isInteractive = !!interactive && Array.isArray(interactive.choices) && interactive.choices.length > 0;
    const endpoint = isInteractive ? '/send/menu' : (isMediaMessage ? '/send/media' : '/send/text');

    const requestBody: Record<string, unknown> = isInteractive
      ? {
          number: e164,
          type: interactive!.type, // 'button' | 'list'
          text: interactive!.text,
          ...(interactive!.footer && { footerText: interactive!.footer }),
          choices: interactive!.choices,
        }
      : isMediaMessage
      ? {
          number: e164,
          type: media_type,
          file: media_url,
          ...(message && { text: message }), // Caption como 'text' conforme documentação
        }
      : {
          number: e164,
          text: message,
        };

    if (replyProviderId) {
      requestBody.replyid = replyProviderId;
    }
    if (forward === true) {
      requestBody.forward = true;
    }

    // UazAPI call - Support for text and media
    try {
      console.log('UazAPI Attempt:', { 
        type: isMediaMessage ? 'MEDIA' : 'TEXT',
        endpoint: endpoint
      });
      
      const resp = await fetch(`${base_url}${endpoint}`, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'token': token
        },
        body: JSON.stringify(requestBody)
      });
      
      let data: any = null;
      let responseText = '';
      
      try {
        responseText = await resp.text();
        data = JSON.parse(responseText);
      } catch (_) {
        data = responseText;
      }
      
      console.log('UazAPI Response:', { 
        status: resp.status, 
        success: resp.ok
      });
      
      if (resp.ok) {
        console.log('Message sent successfully via UazAPI');
        return new Response(JSON.stringify({
          success: true,
          uazapi_response: data,
          phone: e164
        }), {
          headers: { ...corsH, 'Content-Type': 'application/json' }
        });
      }
      
      // If not ok, return error with details
      return new Response(JSON.stringify({
        error: 'Erro ao enviar mensagem via UazAPI',
        status: resp.status,
        statusText: resp.statusText,
        response: data,
        phone: phone,
        processed_phone: e164
      }), {
        status: 502,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
      
    } catch (err) {
      console.error('UazAPI Request Error:', err);
      return new Response(JSON.stringify({
        error: 'Erro de conexão com UazAPI',
        details: sanitizeError(err),
        phone: phone,
        processed_phone: e164
      }), {
        status: 502,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      });
    }
    
  } catch (error) {
    console.error('Error in uazapi-send function:', error);
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      status: 500,
      headers: { ...corsH, 'Content-Type': 'application/json' }
    });
  }
});