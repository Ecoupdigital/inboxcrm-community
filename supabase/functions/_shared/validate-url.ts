/**
 * SSRF Protection Utility
 * Validates URLs to prevent Server-Side Request Forgery attacks.
 * Rejects: private IPs, localhost, link-local, metadata endpoints, non-HTTPS schemes.
 *
 * LIMITAÇÃO CONHECIDA — DNS rebinding: validateUrl checa o HOSTNAME (string), não o IP
 * resolvido. Um hostname público controlado pelo atacante que resolve p/ IP interno
 * (169.254.169.254 etc.) NÃO é pego aqui. Fechar isso exigiria pinar o IP resolvido no
 * fetch (resolve → valida IP → conecta NAQUELE IP com Host/SNI original), o que o fetch
 * padrão do Deno NÃO suporta (sem override de IP). Um pré-check com Deno.resolveDns seria
 * só parcial (TOCTOU: o fetch re-resolve) e Deno.resolveDns não é verificado/garantido no
 * sandbox de Edge Functions do Supabase — adicioná-lo arriscaria quebrar TODO fetch.
 * Mitigação atual: ssrfSafeFetch re-valida cada REDIRECT (fecha o vetor mais comum) +
 * a rede do Edge não expõe a maioria dos serviços internos. Rebinding fica como risco
 * residual aceito até existir cliente HTTP com IP-pinning.
 */

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

// Private/reserved IP ranges in CIDR notation
const BLOCKED_IP_RANGES = [
  // IPv4 private ranges
  { prefix: '10.', description: 'RFC 1918 Class A' },
  { prefix: '172.16.', description: 'RFC 1918 Class B' },
  { prefix: '172.17.', description: 'RFC 1918 Class B' },
  { prefix: '172.18.', description: 'RFC 1918 Class B' },
  { prefix: '172.19.', description: 'RFC 1918 Class B' },
  { prefix: '172.20.', description: 'RFC 1918 Class B' },
  { prefix: '172.21.', description: 'RFC 1918 Class B' },
  { prefix: '172.22.', description: 'RFC 1918 Class B' },
  { prefix: '172.23.', description: 'RFC 1918 Class B' },
  { prefix: '172.24.', description: 'RFC 1918 Class B' },
  { prefix: '172.25.', description: 'RFC 1918 Class B' },
  { prefix: '172.26.', description: 'RFC 1918 Class B' },
  { prefix: '172.27.', description: 'RFC 1918 Class B' },
  { prefix: '172.28.', description: 'RFC 1918 Class B' },
  { prefix: '172.29.', description: 'RFC 1918 Class B' },
  { prefix: '172.30.', description: 'RFC 1918 Class B' },
  { prefix: '172.31.', description: 'RFC 1918 Class B' },
  { prefix: '192.168.', description: 'RFC 1918 Class C' },
  { prefix: '127.', description: 'Loopback' },
  { prefix: '0.', description: 'Current network' },
  { prefix: '169.254.', description: 'Link-local / Cloud metadata' },
  { prefix: '100.64.', description: 'Carrier-grade NAT' },
  { prefix: '198.18.', description: 'Benchmark testing' },
  { prefix: '198.19.', description: 'Benchmark testing' },
  // IPv6 mapped/embedded
  { prefix: '::1', description: 'IPv6 loopback' },
  { prefix: '::ffff:127.', description: 'IPv6-mapped loopback' },
  { prefix: '::ffff:10.', description: 'IPv6-mapped private' },
  { prefix: '::ffff:192.168.', description: 'IPv6-mapped private' },
  { prefix: 'fc00:', description: 'IPv6 ULA' },
  { prefix: 'fd', description: 'IPv6 ULA' },
  { prefix: 'fe80:', description: 'IPv6 link-local' },
];

// Blocked hostnames
const BLOCKED_HOSTNAMES = [
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',       // GCP metadata
  'metadata.google.com',
  'instance-data',                   // AWS alias
  '169.254.169.254',                 // AWS/GCP/Azure metadata IP
  '169.254.170.2',                   // AWS ECS metadata
  'fd00:ec2::254',                   // AWS IPv6 metadata
  '[fd00:ec2::254]',
];

// Allowed schemes
const ALLOWED_SCHEMES = ['https:'];

/**
 * Options for URL validation.
 * @param allowHttp - If true, allows http: scheme (default: false). Use only for Supabase storage URLs.
 * @param allowSupabaseStorage - If true, allows http/https to the project's own Supabase Storage URL.
 */
export interface ValidateUrlOptions {
  allowHttp?: boolean;
  allowSupabaseStorage?: boolean;
}

/**
 * Validates a URL string against SSRF attack vectors.
 *
 * Checks performed:
 * 1. URL is well-formed
 * 2. Scheme is HTTPS only (unless allowHttp is true)
 * 3. Hostname is not in blocked list
 * 4. Hostname is not a private/reserved IP
 * 5. No credentials in URL (user:pass@host)
 *
 * @throws SsrfError if validation fails
 * @returns The parsed URL object (safe to use for fetch)
 */
export function validateUrl(input: string, options: ValidateUrlOptions = {}): URL {
  // Step 1: Parse URL
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SsrfError(`Invalid URL: ${input}`);
  }

  // Step 2: Check scheme
  const allowedSchemes = [...ALLOWED_SCHEMES];
  if (options.allowHttp) {
    allowedSchemes.push('http:');
  }
  if (!allowedSchemes.includes(url.protocol)) {
    throw new SsrfError(`Blocked scheme: ${url.protocol} (allowed: ${allowedSchemes.join(', ')})`);
  }

  // Step 3: No credentials in URL
  if (url.username || url.password) {
    throw new SsrfError('URLs with credentials are not allowed');
  }

  // Step 4: Check hostname against blocklist
  const hostname = url.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.includes(hostname)) {
    throw new SsrfError(`Blocked hostname: ${hostname}`);
  }

  // Step 5: Check if hostname looks like an IP and is in a private range
  // Remove brackets for IPv6
  const cleanHost = hostname.replace(/^\[/, '').replace(/\]$/, '');
  for (const range of BLOCKED_IP_RANGES) {
    if (cleanHost.startsWith(range.prefix.toLowerCase())) {
      throw new SsrfError(`Blocked private IP (${range.description}): ${cleanHost}`);
    }
  }

  // Step 6: Special case — allow Supabase Storage URLs (same project) even over HTTP
  if (options.allowSupabaseStorage) {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    if (supabaseUrl && input.startsWith(supabaseUrl)) {
      return url; // Trusted internal URL
    }
  }

  return url;
}

/**
 * fetch() SSRF-safe: segue redirects MAS re-valida CADA hop com validateUrl.
 *
 * Por que: validateUrl só checa a URL que recebe. Com fetch(redirect:'follow')
 * (default), uma URL inicial pública (que passa no guard) pode responder 3xx →
 * IP interno (ex: 169.254.169.254 metadata cloud) e o fetch seguiria pro alvo
 * interno = SSRF bypass. Aqui usamos redirect:'manual' e re-validamos o Location
 * de cada redirect antes de segui-lo (Deno expõe o 3xx real + header Location).
 *
 * @throws SsrfError se a URL inicial OU qualquer redirect for interno/bloqueado,
 *         ou se exceder maxRedirects.
 */
export async function ssrfSafeFetch(
  input: string,
  init: RequestInit = {},
  options: ValidateUrlOptions & { maxRedirects?: number } = {},
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 4;
  let current = input;
  for (let hop = 0; ; hop++) {
    validateUrl(current, options); // re-valida cada hop (throws SsrfError se interno)
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res; // 3xx sem Location → devolve como veio
      try { await res.body?.cancel(); } catch { /* drena o corpo do redirect */ }
      if (hop >= maxRedirects) {
        throw new SsrfError(`Too many redirects (> ${maxRedirects})`);
      }
      current = new URL(location, current).toString(); // resolve relativo → absoluto
      continue;
    }
    return res;
  }
}
