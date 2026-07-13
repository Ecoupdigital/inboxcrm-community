/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// supabase/functions/gupshup-webhook/media.ts
// deno-lint-ignore-file no-explicit-any
//
// Media download helper for gupshup-webhook with SSRF + size + content-type guards.
// Extracted as separate module (Fase 52-02) for unit testability.

import { validateUrl, SsrfError } from "../_shared/validate-url.ts";

export const MAX_MEDIA_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB (alinhado com limite WhatsApp Cloud)

// Tipos de midia permitidos. Reject text/html, application/octet-stream, etc
// (impede SSRF retornar resposta HTML enganando o cliente, e impede armazenar
// conteudo arbitrario via redirect manipulado).
export const ALLOWED_MEDIA_TYPES = [
  "image/",
  "video/",
  "audio/",
  "application/pdf",
];

// Allowlist de hosts CDN Gupshup. Mantida curta e auditavel — adicionar somente
// hosts oficialmente documentados em https://docs.gupshup.io.
//
// Match e exato OR subdomain (`.gupshup.io`) pra cobrir variacoes de regiao
// (ex: `filemanager.eu.gupshup.io`) sem permitir takeover de subdominios
// externos.
export const GUPSHUP_CDN_HOSTS = [
  "filemanager.gupshup.io",
  "cdn.gupshup.io",
  "media.gupshup.io",
  // OPT-11: Meta CDN — Gupshup BSP modern (Cloud API) repassa URLs
  // diretas do Meta. lookaside.fbsbx.com = whatsapp media proxy oficial.
  "lookaside.fbsbx.com",
  "mmg.whatsapp.net",
  "media.fbcdn.net",
  "scontent.whatsapp.net",
];

export class MediaDownloadError extends Error {
  constructor(public code: string, detail: string) {
    // Prefixa message com `code:` pra facilitar grep em logs + permitir
    // testes matching no message via `assertRejects(..., ..., "<CODE>")`.
    super(`${code}: ${detail}`);
    this.name = "MediaDownloadError";
  }
}

function isAllowlistedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return GUPSHUP_CDN_HOSTS.some(
    (allowed) => h === allowed || h.endsWith(`.${allowed}`),
  );
}

/**
 * Baixa media de URL remota Gupshup e armazena em `chat-media` Storage bucket.
 * Aplica defense-in-depth:
 *   1. SSRF guard via `validateUrl()` (block private IPs, file://, credentials).
 *   2. Allowlist de hosts Gupshup CDN.
 *   3. HEAD request pra checar Content-Length (max 25MB) + Content-Type (media only).
 *   4. GET com re-check de byteLength pos-fetch (defense contra HEAD lie).
 *
 * Lanca `MediaDownloadError` com `code` semantico (caller decide fallback).
 *
 * @returns URL publica do objeto no Supabase Storage.
 */
export async function downloadAndStore(
  admin: any,
  remoteUrl: string,
  orgId: string,
  channelId: string,
): Promise<string> {
  // 1. SSRF guard — block private IPs, file://, credentials, etc
  let parsed: URL;
  try {
    parsed = validateUrl(remoteUrl);
  } catch (e) {
    if (e instanceof SsrfError) {
      console.error(
        `[gupshup-webhook] ❌ SSRF blocked: ${e.message} url=${remoteUrl.substring(0, 100)}`,
      );
      throw new MediaDownloadError("MEDIA_URL_BLOCKED", e.message);
    }
    throw e;
  }

  // 2. Allowlist de hosts Gupshup
  if (!isAllowlistedHost(parsed.hostname)) {
    console.error(
      `[gupshup-webhook] ❌ host nao-allowlist: ${parsed.hostname}`,
    );
    throw new MediaDownloadError(
      "MEDIA_URL_NOT_ALLOWLISTED",
      `Host nao-allowlist: ${parsed.hostname}`,
    );
  }

  // 3. HEAD pra checar tamanho e tipo antes de baixar bytes
  let head: Response;
  try {
    head = await fetch(parsed.toString(), { method: "HEAD" });
  } catch (e) {
    throw new MediaDownloadError(
      "MEDIA_HEAD_NETWORK_ERROR",
      e instanceof Error ? e.message : String(e),
    );
  }
  if (!head.ok) {
    throw new MediaDownloadError(
      "MEDIA_HEAD_FAILED",
      `HEAD status ${head.status}`,
    );
  }
  const contentLengthHeader = head.headers.get("content-length");
  if (!contentLengthHeader) {
    throw new MediaDownloadError(
      "MEDIA_MISSING_CONTENT_LENGTH",
      "Server did not return Content-Length",
    );
  }
  const sizeBytes = parseInt(contentLengthHeader, 10);
  if (Number.isNaN(sizeBytes) || sizeBytes <= 0) {
    throw new MediaDownloadError(
      "MEDIA_INVALID_CONTENT_LENGTH",
      `Invalid Content-Length: ${contentLengthHeader}`,
    );
  }
  if (sizeBytes > MAX_MEDIA_SIZE_BYTES) {
    throw new MediaDownloadError(
      "MEDIA_SIZE_EXCEEDS_LIMIT",
      `Content-Length ${sizeBytes} > max ${MAX_MEDIA_SIZE_BYTES}`,
    );
  }
  const contentType = (head.headers.get("content-type") || "").toLowerCase();
  if (!ALLOWED_MEDIA_TYPES.some((t) => contentType.startsWith(t))) {
    throw new MediaDownloadError(
      "MEDIA_INVALID_CONTENT_TYPE",
      `Content-Type ${contentType} not allowed`,
    );
  }

  // 4. GET real (re-valida URL ja parsed)
  const res = await fetch(parsed.toString());
  if (!res.ok) {
    throw new MediaDownloadError(
      "MEDIA_FETCH_FAILED",
      `GET status ${res.status}`,
    );
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  // Defense contra HEAD lie: re-check tamanho real do body
  if (buf.byteLength > MAX_MEDIA_SIZE_BYTES) {
    throw new MediaDownloadError(
      "MEDIA_SIZE_EXCEEDS_LIMIT_POST",
      `Body ${buf.byteLength} > max ${MAX_MEDIA_SIZE_BYTES}`,
    );
  }

  // 5. Upload no bucket `media-files` (o MESMO usado pelo uazapi-webhook).
  // Fase 88 pós-live: o código original subia pra "chat-media", bucket que NUNCA
  // existiu em prod — toda mídia inbound Gupshup falhava no upload. Confirmado via
  // Storage API (bucket list) e histórico (0 media_url gupshup salvos até 2026-07-03).
  // Extrai extension: prioriza path antes da query, fallback content-type, fallback 'bin'
  const rawExt = parsed.pathname.split(".").pop()?.toLowerCase();
  const ext =
    rawExt && /^[a-z0-9]{1,5}$/.test(rawExt)
      ? rawExt
      : contentType.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/g, "") ||
        "bin";
  const path = `gupshup-media/${orgId}/${channelId}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadErr } = await admin.storage
    .from("media-files")
    .upload(path, buf, { upsert: false, contentType });
  if (uploadErr) {
    throw new MediaDownloadError(
      "MEDIA_STORAGE_UPLOAD_FAILED",
      uploadErr.message || String(uploadErr),
    );
  }
  const { data: pub } = admin.storage.from("media-files").getPublicUrl(path);
  return pub?.publicUrl || "";
}
