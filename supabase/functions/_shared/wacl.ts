// Helpers compartilhados pra WhatsApp Cloud API (Meta Graph)
// Usado por: whatsapp-cloud-oauth (Embedded Signup), whatsapp-cloud-connect-manual

export const GRAPH_VERSION = 'v25.0';

export interface PhoneInfo {
  display_phone_number: string;
  verified_name: string;
  quality_rating: string;
}

/** Generate a random 6-digit PIN for phone registration. */
export function generatePin(): string {
  return String(Math.floor(Math.random() * 900000) + 100000);
}

async function postSubscribedApps(
  wabaId: string,
  accessToken: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${wabaId}/subscribed_apps`;
  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });
}

/**
 * Ensure the Meta App itself has a webhook subscription registered for
 * whatsapp_business_account object pointing to our global callback URL.
 *
 * Uses App Access Token (`{app_id}|{app_secret}`) — does NOT require any user
 * token. Idempotent: Meta accepts repeated calls and just updates the config.
 *
 * Without this, /{waba}/subscribed_apps with override_callback_uri fails
 * because Meta requires the app to have a base callback configured first.
 */
export interface AppCredentials {
  id: string;
  secret: string;
}

export async function ensureAppWebhookSubscription(
  callbackUrl: string,
  appCreds?: AppCredentials,
): Promise<void> {
  const appId = appCreds?.id || Deno.env.get('META_APP_ID');
  const appSecret = appCreds?.secret || Deno.env.get('META_APP_SECRET');
  const globalVerifyToken = Deno.env.get('META_WHATSAPP_GLOBAL_VERIFY_TOKEN');
  if (!appId || !appSecret) {
    throw new Error('app_id and app_secret are required (passed explicitly or via env)');
  }
  if (!globalVerifyToken) {
    throw new Error('META_WHATSAPP_GLOBAL_VERIFY_TOKEN must be configured (webhook GET handshake)');
  }

  const appAccessToken = `${appId}|${appSecret}`;
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${appId}/subscriptions`;
  const body = {
    object: 'whatsapp_business_account',
    callback_url: callbackUrl,
    verify_token: globalVerifyToken,
    fields: 'messages,message_template_status_update,account_update,phone_number_quality_update,business_capability_update,smb_message_echoes,history,smb_app_state_sync',
    include_values: true,
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${appAccessToken}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`App webhook subscription failed (${resp.status}): ${t}`);
  }
}

/**
 * Subscribe the WABA to the app so it sends events to the configured callback.
 *
 * Strategy:
 * 1) Ensure app-level webhook subscription exists (idempotent, uses App
 *    Access Token).
 * 2) POST /{waba}/subscribed_apps (basic subscribe) — links WABA to app.
 *    Events flow to the app-level callback automatically.
 *
 * `override_callback_uri` is NOT used — it requires advanced setup and fails
 * with code 100 for new apps. App-level callback is simpler and reliable.
 *
 * Throws on failure — caller should treat as non-fatal.
 */
export interface SubscribeResult {
  /** Whether webhook is fully wired (app-level subscription + WABA subscribe). */
  fully_wired: boolean;
  /** If false, user must configure callback URL manually in the app dashboard. */
  manual_setup_required: boolean;
}

export async function subscribeWebhook(
  wabaId: string,
  accessToken: string,
  _verifyToken: string,
  callbackUrl: string,
  appCreds?: AppCredentials,
): Promise<SubscribeResult> {
  let fullyWired = false;
  let manualSetupRequired = true;

  // Step 1 (optional): Configure app-level webhook subscription. Requires
  // app_id + app_secret. If those are not provided AND env credentials don't
  // match the token's app, this step is skipped and the user must configure
  // the callback URL manually in their app dashboard.
  if (appCreds) {
    try {
      await ensureAppWebhookSubscription(callbackUrl, appCreds);
      console.log('[wacl] app-level webhook subscription ensured');
      fullyWired = true;
      manualSetupRequired = false;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[wacl] ensureAppWebhookSubscription with user creds failed:', msg);
    }
  }

  // Step 2: Link this WABA to whichever app owns the user token. WABA events
  // will flow to that app's configured callback URL.
  const resp = await postSubscribedApps(wabaId, accessToken, {});
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`WABA subscribe failed (${resp.status}): ${t}`);
  }
  console.log('[wacl] WABA subscribed to app');

  return { fully_wired: fullyWired, manual_setup_required: manualSetupRequired };
}

/**
 * Register the phone number with the WhatsApp Cloud API.
 * Accepts error codes 133005/133006 (already registered) as success.
 */
export async function registerPhone(
  phoneNumberId: string,
  accessToken: string,
  pin: string,
): Promise<void> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/register`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
  });
  if (!resp.ok) {
    const text = await resp.text();
    let err: { error?: { code?: number } } = {};
    try { err = JSON.parse(text); } catch { /* ignore */ }
    const code = err?.error?.code;
    if (code === 133006 || code === 133005) {
      console.log(`[wacl] phone already registered (code=${code}), continuing`);
      return;
    }
    throw new Error(`Phone register failed (${resp.status}): ${text}`);
  }
}

/**
 * Fetch phone number metadata from Graph API.
 * Returns empty strings on failure (used to validate token reachability).
 * Throws if HTTP is 401/403 (invalid token) so caller can return a clear error.
 */
export async function fetchPhoneInfo(
  phoneNumberId: string,
  accessToken: string,
  { strict = false }: { strict?: boolean } = {},
): Promise<PhoneInfo> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) {
    const t = await resp.text();
    if (strict || resp.status === 401 || resp.status === 403 || resp.status === 404) {
      throw new Error(`Graph API validation failed (${resp.status}): ${t}`);
    }
    console.warn(`[wacl] fetchPhoneInfo failed (non-fatal): ${t}`);
    return { display_phone_number: '', verified_name: '', quality_rating: 'UNKNOWN' };
  }
  const data = await resp.json();
  return {
    display_phone_number: data.display_phone_number || '',
    verified_name: data.verified_name || '',
    quality_rating: data.quality_rating || 'UNKNOWN',
  };
}

export interface WabaPhoneNumber {
  id: string;
  display_phone_number: string;
  verified_name: string;
  quality_rating: string;
  /** 'SMB_APP' = número operando no WhatsApp Business App (coexistência). */
  platform_type?: string;
  /** true = número em coexistência (registrado no app do celular). */
  is_on_biz_app?: boolean;
}

/**
 * Lista os números de um WABA. Usado pelo Embedded Signup coexistência:
 * o postMessage FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING traz só waba_id,
 * o phone_number_id é resolvido aqui no backend (decisão D4 da fase 95).
 */
export async function listWabaPhoneNumbers(
  wabaId: string,
  accessToken: string,
): Promise<WabaPhoneNumber[]> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,platform_type,is_on_biz_app`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`List WABA phone numbers failed (${resp.status}): ${t}`);
  }
  const data = await resp.json();
  return Array.isArray(data?.data) ? data.data : [];
}

/**
 * Fallback de detecção de coexistência (finding F-01 do revisor da fase 95):
 * o endpoint de LISTA /{waba_id}/phone_numbers às vezes omite `is_on_biz_app`
 * ou devolve `platform_type=CLOUD_API` mesmo com o número em coexistência.
 * Consulta o node do número isolado, que é mais confiável para esses 2 campos.
 * Non-fatal: falha aqui não deve travar o onboarding, só significa que a
 * decisão de pular o registerPhone cai de volta nos dados (possivelmente
 * incompletos) da lista — registerPhone já trata "already registered" como
 * sucesso, então o pior caso é uma chamada redundante, não destrutiva.
 */
export async function fetchPhoneCoexistenceInfo(
  phoneNumberId: string,
  accessToken: string,
): Promise<{ platform_type?: string; is_on_biz_app?: boolean }> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}?fields=platform_type,is_on_biz_app`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) {
    const t = await resp.text();
    console.warn(`[wacl] fetchPhoneCoexistenceInfo failed (non-fatal): ${t}`);
    return {};
  }
  const data = await resp.json();
  return { platform_type: data.platform_type, is_on_biz_app: data.is_on_biz_app };
}
