// Fase 82-01: leitura tolerante do token UazAPI.
// Prefere config_json.token_encrypted (campo separado cifrado, padrão whatsapp-cloud);
// cai p/ config_json.token legado plaintext (até o backfill 82-03). Aditivo e reversível.
import { decryptApiKey } from './crypto.ts';

type ChannelLike = { config_json?: Record<string, unknown> | null } | null | undefined;

/** Retorna o token UazAPI em claro, tolerante a cifrado (token_encrypted) ou legado (token). */
export async function getUazToken(channel: ChannelLike): Promise<string> {
  const cfg = (channel?.config_json ?? {}) as Record<string, unknown>;
  const enc = cfg.token_encrypted;
  if (typeof enc === 'string' && enc.length > 0) {
    return await decryptApiKey(enc); // decryptApiKey retorna as-is se nao for 'enc:v1:'
  }
  const legacy = cfg.token;
  return typeof legacy === 'string' ? legacy : '';
}

/** Hash determinístico do token CRU (sem trim/case) p/ lookup não-secreto. Idêntico dos 2 lados. */
export async function tokenSha256(plaintextToken: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plaintextToken));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
