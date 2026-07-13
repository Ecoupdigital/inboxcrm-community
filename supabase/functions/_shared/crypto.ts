/**
 * AES-256-GCM encryption/decryption for API keys at rest.
 * Requires API_KEY_ENCRYPTION_SECRET env var (64 hex chars = 32 bytes).
 *
 * Generate with: openssl rand -hex 32
 * Set as Supabase secret: supabase secrets set API_KEY_ENCRYPTION_SECRET=<value>
 */

function getEncryptionKey(): Uint8Array {
  const hex = Deno.env.get('API_KEY_ENCRYPTION_SECRET');
  if (!hex || hex.length !== 64) {
    throw new Error('API_KEY_ENCRYPTION_SECRET env var must be 64 hex characters (32 bytes)');
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function encryptApiKey(plaintext: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    // cast: Uint8Array e um BufferSource valido em runtime; libs TS recentes
    // diferenciam Uint8Array<ArrayBufferLike> de ArrayBufferView<ArrayBuffer>
    // (false-positive do Web Crypto importKey 'raw').
    getEncryptionKey() as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  // Format: "enc:v1:" + base64(iv + ciphertext)
  const combined = new Uint8Array(iv.length + new Uint8Array(ciphertext).length);
  combined.set(iv);
  combined.set(new Uint8Array(ciphertext), iv.length);
  const b64 = btoa(String.fromCharCode(...combined));
  return `enc:v1:${b64}`;
}

export async function decryptApiKey(stored: string): Promise<string> {
  // If not encrypted (no prefix), return as-is for backward compatibility
  if (!stored.startsWith('enc:v1:')) {
    return stored;
  }
  const b64 = stored.substring('enc:v1:'.length);
  const combined = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const key = await crypto.subtle.importKey(
    'raw',
    // cast: Uint8Array e um BufferSource valido em runtime; libs TS recentes
    // diferenciam Uint8Array<ArrayBufferLike> de ArrayBufferView<ArrayBuffer>
    // (false-positive do Web Crypto importKey 'raw').
    getEncryptionKey() as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );
  return new TextDecoder().decode(decrypted);
}
