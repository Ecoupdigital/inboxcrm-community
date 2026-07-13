/* eslint-disable @typescript-eslint/no-explicit-any -- payload dinamico do UazAPI (chat/details) */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { validateUrl, SsrfError } from '../_shared/validate-url.ts';
import { getUazToken } from '../_shared/uaz-channel.ts';

// Fase 82-02: leitura server-side do UazAPI (chat/details, avatar). O browser NUNCA
// recebe o token da instancia. Substitui as chamadas client-side de uazApiService.
// So leitura (REGRA DE OURO: nenhum envio de mensagem aqui).

const DEFAULT_BASE_URL = 'https://ecoup.uazapi.com';

function formatPhone(phone: string): string {
  const clean = phone.replace(/@.*$/, '').replace(/\D/g, '');
  if (!clean.startsWith('55') && clean.length >= 10) return `55${clean}`;
  return clean;
}

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsH, 'Content-Type': 'application/json' } });

  try {
    // Client com a JWT do usuario: a RLS de channels_crmecoup ja restringe o SELECT
    // a canais da org do membro. Se o canal nao for visivel, retorna 404 (cobre sem-acesso).
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
    );

    const parsed = await req.json().catch(() => ({}));
    const { channel_id, action, phone } = parsed as {
      channel_id?: string;
      action?: 'chat_details' | 'avatar';
      phone?: string;
    };
    const preview = (parsed as { preview?: boolean }).preview ?? true;

    if (!channel_id || !phone) {
      return json({ error: 'Campos obrigatorios: channel_id, phone' }, 400);
    }
    const act = action === 'avatar' ? 'avatar' : 'chat_details';

    const { data: channel, error: chErr } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('id', channel_id)
      .eq('is_active', true)
      .maybeSingle();

    if (chErr || !channel) {
      return json({ error: 'Canal nao encontrado ou sem acesso' }, 404);
    }

    const config = (channel.config_json ?? {}) as Record<string, unknown>;
    const base_url = (config.base_url as string) || (config.baseUrl as string) || DEFAULT_BASE_URL;
    const token = await getUazToken(channel); // Fase 82-01: tolerante token_encrypted/legado
    const instance_name = config.instance_name as string | undefined;

    if (!token) {
      return json({ error: 'Canal sem credenciais' }, 400);
    }

    // SSRF: base_url vem do banco. Valida antes de qualquer fetch.
    try {
      validateUrl(String(base_url));
    } catch (e) {
      if (e instanceof SsrfError) return json({ error: `base_url bloqueada: ${e.message}` }, 400);
      throw e;
    }

    const number = formatPhone(phone);

    const resp = await fetch(`${base_url}/chat/details`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', token },
      body: JSON.stringify({ number, preview }),
    });

    // 503 "WhatsApp disconnected" e estado conhecido da instancia (circuit breaker no front).
    if (resp.status === 503) {
      let errorBody: { error?: boolean; message?: string } = {};
      try { errorBody = await resp.json(); } catch (_) { /* ignore */ }
      if (errorBody?.message?.toLowerCase().includes('disconnected')) {
        return json({ ok: false, reason: 'disconnected', instance_name });
      }
      return json({ ok: false, reason: 'transient' });
    }

    // 5xx / 429 transientes: nao envenenar cache no front.
    if (resp.status >= 500 || resp.status === 429) {
      return json({ ok: false, reason: 'transient' });
    }

    if (!resp.ok) {
      return json({ ok: false, reason: 'unavailable' });
    }

    const data: any = await resp.json();

    if (act === 'avatar') {
      // Devolve so o necessario para o avatar.
      return json({
        ok: true,
        instance_name,
        data: { image: data?.image ?? null, imagePreview: data?.imagePreview ?? null },
      });
    }

    return json({ ok: true, instance_name, data });
  } catch (error) {
    console.error('Error in uazapi-fetch:', error);
    return json({ error: sanitizeError(error) }, 500);
  }
});
