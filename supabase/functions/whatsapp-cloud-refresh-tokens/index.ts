/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// deno-lint-ignore-file no-explicit-any
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';
import { encryptApiKey, decryptApiKey } from '../_shared/crypto.ts';

/**
 * Cron job: whatsapp-cloud-refresh-tokens
 *
 * Verifica canais whatsapp_cloud com User Access Token proximo da expiracao
 * e tenta renovar via Graph API (fb_exchange_token).
 *
 * Execucao: diaria as 3am UTC (via pg_cron).
 *
 * Logica de token type:
 * - System User Token: nao tem expiracao (token_type = 'system_user' ou sem subscribed_at)
 * - User Access Token: expira em ~60 dias (padrao Meta)
 *
 * config_json do canal:
 *   access_token_encrypted: string (AES-256-GCM)
 *   subscribed_at: ISO string (quando o OAuth foi feito)
 *   token_expires_in: number (segundos, optional — default 60*24*3600)
 *   token_type: 'system_user' | 'user' (optional — ausente = user token)
 *   last_refresh_at: ISO string (atualizado apos refresh bem-sucedido)
 *
 * Env vars necessarias:
 *   META_APP_ID: App ID do aplicativo Meta
 *   META_APP_SECRET: App Secret do aplicativo Meta
 *   API_KEY_ENCRYPTION_SECRET: chave de criptografia (compartilhada com crypto.ts)
 */

const GRAPH_VERSION = 'v25.0';
const REFRESH_THRESHOLD_DAYS = 7;
const DEFAULT_TOKEN_EXPIRES_SECS = 60 * 24 * 3600; // 60 dias em segundos

interface RefreshResult {
  access_token: string;
  expires_in: number;
}

/**
 * Renova User Access Token via Graph API usando fb_exchange_token grant.
 * Retorna null se META_APP_ID/META_APP_SECRET nao estao configurados ou se o refresh falhar.
 */
async function refreshUserToken(currentToken: string): Promise<RefreshResult | null> {
  const appId = Deno.env.get('META_APP_ID');
  const appSecret = Deno.env.get('META_APP_SECRET');

  if (!appId || !appSecret) {
    console.warn('[wacl-refresh] META_APP_ID ou META_APP_SECRET nao configurados — skip refresh');
    return null;
  }

  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set('grant_type', 'fb_exchange_token');
  url.searchParams.set('client_id', appId);
  url.searchParams.set('client_secret', appSecret);
  url.searchParams.set('fb_exchange_token', currentToken);

  try {
    const resp = await fetch(url.toString(), { method: 'GET' });
    if (!resp.ok) {
      const body = await resp.text();
      console.error(`[wacl-refresh] Graph API retornou ${resp.status}: ${body}`);
      return null;
    }
    const data = await resp.json();
    if (!data.access_token) {
      console.error('[wacl-refresh] Graph API nao retornou access_token:', data);
      return null;
    }
    return {
      access_token: data.access_token,
      expires_in: data.expires_in || DEFAULT_TOKEN_EXPIRES_SECS,
    };
  } catch (e) {
    console.error('[wacl-refresh] erro ao chamar Graph API:', e);
    return null;
  }
}

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsH });

  try {
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) return errorResponse(auth.error, 401, req.headers.get('origin'));
    const admin = auth.supabaseAdmin;
    // deno check: auth.supabaseAdmin e tipado como possivelmente null;
    // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
    if (!admin) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

    // SEC (cross-org): esta função opera GLOBALMENTE sobre os canais whatsapp_cloud de TODAS as
    // orgs (rotação de User Access Token Meta) — é operação de CRON, sem channel_id. verifyJWTOrCron
    // aceita qualquer JWT autenticado; sem este gate, qualquer usuário (qualquer org/role) forçaria
    // rotação em massa dos tokens Meta alheios (quota + risco de quebrar canais). Cron-only, como o
    // path global de whatsapp-cloud-templates-sync (#246). Cron/service_role (source != 'jwt') passam.
    if (auth.source === 'jwt') {
      return errorResponse('Forbidden: token refresh is cron-only', 403, req.headers.get('origin'));
    }

    // Busca canais whatsapp_cloud ativos
    const { data: channels, error: fetchErr } = await admin
      .from('channels_crmecoup')
      .select('id, name, config_json')
      .eq('type', 'whatsapp_cloud')
      .eq('is_active', true);

    if (fetchErr) {
      console.error('[wacl-refresh] erro ao buscar canais:', fetchErr);
      return errorResponse(fetchErr.message, 500, req.headers.get('origin'));
    }

    const results: any[] = [];

    for (const ch of channels || []) {
      const cfg = (ch.config_json || {}) as any;

      // Pula tokens que nao expiram: system_user (manual) e business
      // (Embedded Signup atual entrega Business Integration System User token,
      // default never-expire, decisão D7 da fase 95). O fb_exchange_token abaixo
      // só funciona pra User Tokens do app META_APP_ID (fluxo legado).
      if (cfg.token_type === 'system_user' || cfg.token_type === 'business') {
        results.push({ id: ch.id, name: ch.name, status: `skipped_${cfg.token_type}` });
        continue;
      }

      // Pula canais sem token armazenado
      if (!cfg.access_token_encrypted) {
        results.push({ id: ch.id, name: ch.name, status: 'no_token' });
        continue;
      }

      // Calcula tempo restante ate expiracao
      const subscribedAt = cfg.subscribed_at
        ? new Date(cfg.subscribed_at).getTime()
        : cfg.last_refresh_at
          ? new Date(cfg.last_refresh_at).getTime()
          : 0;

      if (!subscribedAt) {
        // Sem data de referencia: nao consegue calcular expiracao, tenta refresh preventivo
        console.warn(`[wacl-refresh] canal ${ch.id} sem subscribed_at — refresh preventivo`);
      } else {
        const expiresInSec: number = cfg.token_expires_in || DEFAULT_TOKEN_EXPIRES_SECS;
        const expiresAtMs = subscribedAt + expiresInSec * 1000;
        const daysToExpire = (expiresAtMs - Date.now()) / (24 * 3600 * 1000);

        if (daysToExpire > REFRESH_THRESHOLD_DAYS) {
          console.log(`[wacl-refresh] canal ${ch.id} ok — ${daysToExpire.toFixed(1)} dias restantes`);
          results.push({
            id: ch.id,
            name: ch.name,
            status: 'fresh',
            days_remaining: Math.round(daysToExpire),
          });
          continue;
        }

        console.log(`[wacl-refresh] canal ${ch.id} proximo da expiracao — ${daysToExpire.toFixed(1)} dias restantes — tentando refresh`);
      }

      // Tenta refresh
      try {
        const currentToken = await decryptApiKey(cfg.access_token_encrypted);
        const refreshed = await refreshUserToken(currentToken);

        if (!refreshed) {
          console.error(`[wacl-refresh] falha ao renovar token do canal ${ch.id}`);
          results.push({ id: ch.id, name: ch.name, status: 'refresh_failed' });
          continue;
        }

        // Encripta novo token e salva
        const newEncrypted = await encryptApiKey(refreshed.access_token);
        const { error: updErr } = await admin
          .from('channels_crmecoup')
          .update({
            config_json: {
              ...cfg,
              access_token_encrypted: newEncrypted,
              is_token_encrypted: true,
              token_expires_in: refreshed.expires_in,
              subscribed_at: new Date().toISOString(),
              last_refresh_at: new Date().toISOString(),
            },
          })
          .eq('id', ch.id);

        if (updErr) {
          console.error(`[wacl-refresh] erro ao salvar token renovado para canal ${ch.id}:`, updErr);
          results.push({ id: ch.id, name: ch.name, status: 'save_error', error: updErr.message });
        } else {
          console.log(`[wacl-refresh] token renovado com sucesso para canal ${ch.id} (novo expires_in: ${refreshed.expires_in}s)`);
          results.push({
            id: ch.id,
            name: ch.name,
            status: 'refreshed',
            new_expires_in_days: Math.round(refreshed.expires_in / 86400),
          });
        }
      } catch (e: any) {
        console.error(`[wacl-refresh] excecao ao processar canal ${ch.id}:`, e);
        results.push({ id: ch.id, name: ch.name, status: 'error', error: e?.message });
      }
    }

    const summary = {
      total: results.length,
      refreshed: results.filter((r) => r.status === 'refreshed').length,
      fresh: results.filter((r) => r.status === 'fresh').length,
      failed: results.filter((r) => r.status === 'refresh_failed' || r.status === 'error' || r.status === 'save_error').length,
      skipped: results.filter((r) => r.status.startsWith('skipped') || r.status === 'no_token').length,
    };

    console.log('[wacl-refresh] resultado:', summary);
    return jsonResponse({ success: true, ...summary, results }, 200, req.headers.get('origin'));
  } catch (err) {
    console.error('[wacl-refresh-tokens] fatal:', err);
    return errorResponse(sanitizeError(err), 500, req.headers.get('origin'));
  }
});
