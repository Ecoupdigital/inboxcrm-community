// supabase/functions/_shared/asaas-client.ts
/**
 * Cliente compartilhado pra Asaas API.
 *
 * Quirk Asaas: header auth e' `access_token: $aact_...` (NAO o esquema OAuth-padrao Bearer).
 * Base URL: ASAAS_ENV=sandbox    -> https://api-sandbox.asaas.com/v3
 *           ASAAS_ENV=production -> https://api.asaas.com/v3
 *
 * Variaveis env obrigatorias:
 * - ASAAS_ENV:          'sandbox' | 'production' (default 'sandbox')
 * - ASAAS_SANDBOX_KEY:  chave sandbox (usada se env=sandbox)
 * - ASAAS_PROD_KEY:     chave producao (usada se env=production)
 *
 * Retry: backoff exponencial em 429. Max 3 tentativas por default.
 *
 * Usage:
 *   const cust  = await fetchAsaas('POST', '/customers', { name, cpfCnpj, email });
 *   const custs = await fetchAsaas<{ data: AsaasCustomer[] }>('GET', '/customers?externalReference=X');
 *
 * Com API key customizada (ex: subcontas que usam sua propria key):
 *   const payment = await fetchAsaas('POST', '/payments', body, { apiKey: subaccountKeyPlain });
 *
 * Ref: Fase 22 / RESEARCH 2.1 + 2.5
 */

export interface AsaasFetchOptions {
  /** Override da API key (ex: chave decriptada da subconta). Default: chave da conta master. */
  apiKey?: string;
  /** Override da base URL (ex: para tests). Default: por ASAAS_ENV. */
  baseUrl?: string;
  /** Max retries em 429. Default: 3 */
  maxRetries?: number;
  /** Timeout em ms por request. Default: 15000 */
  timeoutMs?: number;
}

export interface AsaasError extends Error {
  status: number;
  body: unknown;
}

function resolveBaseUrl(override?: string): string {
  if (override) return override;
  const env = Deno.env.get('ASAAS_ENV') || 'sandbox';
  if (env === 'production') return 'https://api.asaas.com/v3';
  return 'https://api-sandbox.asaas.com/v3';
}

function resolveApiKey(override?: string): string {
  if (override) return override;
  const env = Deno.env.get('ASAAS_ENV') || 'sandbox';
  const key = env === 'production'
    ? Deno.env.get('ASAAS_PROD_KEY')
    : Deno.env.get('ASAAS_SANDBOX_KEY');
  if (!key) {
    throw new Error(`Missing env var: ASAAS_${env === 'production' ? 'PROD' : 'SANDBOX'}_KEY`);
  }
  return key;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Faz fetch pra Asaas API respeitando:
 *  - header `access_token` (nao Bearer)
 *  - base URL por ASAAS_ENV
 *  - retry exponencial em 429 honrando RateLimit-Reset / Retry-After
 *  - timeout controlado por AbortController
 *
 * Erros HTTP != 429 sao lancados imediatamente como AsaasError.
 */
export async function fetchAsaas<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  endpoint: string,
  body?: unknown,
  opts: AsaasFetchOptions = {},
): Promise<T> {
  const baseUrl = resolveBaseUrl(opts.baseUrl);
  const apiKey = resolveApiKey(opts.apiKey);
  const maxRetries = opts.maxRetries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 15000;

  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'access_token': apiKey,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'User-Agent': 'inbox-deal-flow/22.0',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);

      // Rate-limited: honor RateLimit-Reset ou backoff exponencial
      if (res.status === 429) {
        if (attempt >= maxRetries) {
          const text = await res.text().catch(() => '');
          const err = new Error(
            `Asaas rate-limit after ${maxRetries} retries: ${text}`,
          ) as AsaasError;
          err.status = 429;
          err.body = text;
          throw err;
        }
        const reset = Number(
          res.headers.get('RateLimit-Reset') ||
            res.headers.get('Retry-After') ||
            0,
        );
        const backoff = reset > 0
          ? reset * 1000
          : Math.min(30000, 500 * Math.pow(2, attempt));
        console.warn(
          `[asaas-client] 429 on ${method} ${endpoint}, waiting ${backoff}ms (attempt ${attempt + 1}/${maxRetries})`,
        );
        await sleep(backoff);
        continue;
      }

      const text = await res.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }

      if (!res.ok) {
        const snippet = JSON.stringify(data).slice(0, 500);
        const err = new Error(
          `Asaas ${method} ${endpoint} failed: ${res.status} ${snippet}`,
        ) as AsaasError;
        err.status = res.status;
        err.body = data;
        throw err;
      }

      return data as T;
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      const status = (e as AsaasError)?.status;
      // Retry apenas em 429 (tratado acima) ou em erros de rede sem status
      if (status && status !== 429) {
        throw e;
      }
      if (attempt < maxRetries) {
        const backoff = Math.min(30000, 500 * Math.pow(2, attempt));
        console.warn(
          `[asaas-client] network/429 retry in ${backoff}ms:`,
          (e as Error).message,
        );
        await sleep(backoff);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

/**
 * Helper idempotency: busca customer por externalReference antes de criar.
 * Retorna o customer existente se achar, null se nao.
 */
export async function findCustomerByExternalRef(
  externalRef: string,
  opts?: AsaasFetchOptions,
): Promise<
  {
    id: string;
    name: string;
    email: string;
    externalReference: string;
  } | null
> {
  const encoded = encodeURIComponent(externalRef);
  const res = await fetchAsaas<{ data: Array<Record<string, unknown>> }>(
    'GET',
    `/customers?externalReference=${encoded}&limit=1`,
    undefined,
    opts,
  );
  const rows = res.data || [];
  if (rows.length === 0) return null;
  const row = rows[0] as {
    id: string;
    name: string;
    email: string;
    externalReference: string;
  };
  return row;
}
