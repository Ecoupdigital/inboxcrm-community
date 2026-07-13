/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
// supabase/functions/gupshup-webhook/test.ts
//
// Unit tests para gupshup-webhook (Fase 52-02, validado em 52-06):
// SSRF + size guard + content-type + media allowlist.
// Run: /root/.deno/bin/deno test supabase/functions/gupshup-webhook/test.ts --allow-all
//
// Cobertura atual (12 cenarios):
//   1. validateUrl: blocked private IP 169.254.x (AWS metadata)
//   2. validateUrl: blocked file:// scheme
//   3. validateUrl: allows valid Gupshup CDN HTTPS URL
//   4. media: exports MAX_MEDIA_SIZE_BYTES = 25MB
//   5. media: ALLOWED_MEDIA_TYPES inclui image/video/audio/pdf
//   6. media: GUPSHUP_CDN_HOSTS inclui hosts oficiais
//   7. downloadAndStore: rejeita Content-Length > 25MB
//   8. downloadAndStore: rejeita Content-Length missing
//   9. downloadAndStore: rejeita Content-Type nao-media (text/html)
//  10. downloadAndStore: rejeita host nao-allowlist (attacker.com)
//  11. downloadAndStore: rejeita SSRF private IP (169.254.x)
//  12. downloadAndStore: happy path - valid CDN url + image/jpeg + 1MB
//
// 52-06 status check: imports validados pos-refactor 52-03 (extracao de media.ts).
//   `import { downloadAndStore } from "./media.ts"` -> OK
//   `import { validateUrl } from "../_shared/validate-url.ts"` -> OK
//   Suite passa: 12/12 ok (23ms).
//
// TODO (deferred): integration test handler-level (mock supabase + dispatch
// completo da Request) pra cenarios de auth (TOKEN_REQUIRED / INVALID_WEBHOOK_TOKEN
// / MISSING_TOKEN_OR_APP). Mockar o admin client + chamar o handler exportado
// envolve replicar muita configuracao de service_role JWT + supabase-js stubs.
// Auth ja esta coberta end-to-end na suite Playwright em
// tests/e2e/channels/gupshup-provider.spec.ts (cenario webhook_auth_token,
// Fase 52-06) que valida os 3 retornos 401 contra o edge function real
// deployed em prod. Se essa cobertura Deno-side virar necessaria no futuro,
// extrair handler -> handler.ts puro + chamar com Request fake (mirror do
// pattern usado em uazapi-webhook se aplicavel).

import {
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SsrfError, validateUrl } from "../_shared/validate-url.ts";
import {
  ALLOWED_MEDIA_TYPES,
  downloadAndStore,
  GUPSHUP_CDN_HOSTS,
  MAX_MEDIA_SIZE_BYTES,
  MediaDownloadError,
} from "./media.ts";

// ----- validateUrl tests (SSRF guard) -----

Deno.test("validateUrl: blocks private IP 169.254.169.254 (AWS metadata)", () => {
  assertThrows(
    () => validateUrl("https://169.254.169.254/latest/meta-data"),
    SsrfError,
  );
});

Deno.test("validateUrl: blocks file:// scheme", () => {
  assertThrows(
    () => validateUrl("file:///etc/passwd"),
    SsrfError,
  );
});

Deno.test("validateUrl: allows valid Gupshup CDN HTTPS URL", () => {
  const url = validateUrl("https://cdn.gupshup.io/media/foo.jpg");
  assertEquals(url.hostname, "cdn.gupshup.io");
  assertEquals(url.protocol, "https:");
});

// Sanity: garante que constantes exportadas estao consistentes
Deno.test("media: exports MAX_MEDIA_SIZE_BYTES = 25MB", () => {
  assertEquals(MAX_MEDIA_SIZE_BYTES, 25 * 1024 * 1024);
});

Deno.test("media: ALLOWED_MEDIA_TYPES inclui image/video/audio/pdf", () => {
  assertEquals(ALLOWED_MEDIA_TYPES.includes("image/"), true);
  assertEquals(ALLOWED_MEDIA_TYPES.includes("video/"), true);
  assertEquals(ALLOWED_MEDIA_TYPES.includes("audio/"), true);
  assertEquals(ALLOWED_MEDIA_TYPES.includes("application/pdf"), true);
});

Deno.test("media: GUPSHUP_CDN_HOSTS inclui hosts oficiais", () => {
  assertEquals(GUPSHUP_CDN_HOSTS.includes("filemanager.gupshup.io"), true);
  assertEquals(GUPSHUP_CDN_HOSTS.includes("cdn.gupshup.io"), true);
});

// ----- downloadAndStore tests (size + content-type guards) -----
//
// Strategy: substituir globalThis.fetch por mock temporario que retorna
// headers especificos pra cada cenario. Cada teste guarda/restaura o
// fetch original num try/finally pra nao contaminar outros testes.

const fakeAdmin = {
  storage: {
    from: () => ({
      upload: () => Promise.resolve({ error: null }),
      getPublicUrl: () => ({ data: { publicUrl: "https://example/pub" } }),
    }),
  },
} as any;

Deno.test("downloadAndStore: rejects Content-Length > 25MB (HEAD)", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (
    _input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    if (init?.method === "HEAD") {
      return Promise.resolve(
        new Response(null, {
          status: 200,
          headers: {
            "content-length": String(30 * 1024 * 1024), // 30MB
            "content-type": "image/jpeg",
          },
        }),
      );
    }
    return Promise.resolve(new Response(new Uint8Array(1024)));
  };

  try {
    await assertRejects(
      () =>
        downloadAndStore(
          fakeAdmin,
          "https://cdn.gupshup.io/foo.jpg",
          "org-1",
          "chan-1",
        ),
      MediaDownloadError,
      "MEDIA_SIZE_EXCEEDS_LIMIT",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("downloadAndStore: rejects missing Content-Length header", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (
    _input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    if (init?.method === "HEAD") {
      return Promise.resolve(
        new Response(null, {
          status: 200,
          headers: { "content-type": "image/jpeg" }, // sem content-length
        }),
      );
    }
    return Promise.resolve(new Response(new Uint8Array(1024)));
  };

  try {
    await assertRejects(
      () =>
        downloadAndStore(
          fakeAdmin,
          "https://cdn.gupshup.io/foo.jpg",
          "org-1",
          "chan-1",
        ),
      MediaDownloadError,
      "MEDIA_MISSING_CONTENT_LENGTH",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("downloadAndStore: rejects non-media Content-Type (text/html)", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (
    _input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    if (init?.method === "HEAD") {
      return Promise.resolve(
        new Response(null, {
          status: 200,
          headers: {
            "content-length": "1024",
            "content-type": "text/html",
          },
        }),
      );
    }
    return Promise.resolve(new Response(new Uint8Array(1024)));
  };

  try {
    await assertRejects(
      () =>
        downloadAndStore(
          fakeAdmin,
          "https://cdn.gupshup.io/foo.html",
          "org-1",
          "chan-1",
        ),
      MediaDownloadError,
      "MEDIA_INVALID_CONTENT_TYPE",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("downloadAndStore: rejects host nao-allowlist (attacker.com)", async () => {
  // Mock fetch nao deve ser chamado — guard host falha antes.
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (): Promise<Response> => {
    fetchCalled = true;
    return Promise.resolve(new Response(null, { status: 200 }));
  };

  try {
    await assertRejects(
      () =>
        downloadAndStore(
          fakeAdmin,
          "https://attacker.com/evil.jpg",
          "org-1",
          "chan-1",
        ),
      MediaDownloadError,
      "MEDIA_URL_NOT_ALLOWLISTED",
    );
    assertEquals(fetchCalled, false, "fetch deve ser bloqueado antes de chamar");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("downloadAndStore: rejects SSRF private IP (169.254.x)", async () => {
  // validateUrl bloqueia antes do fetch
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (): Promise<Response> => {
    fetchCalled = true;
    return Promise.resolve(new Response(null, { status: 200 }));
  };

  try {
    await assertRejects(
      () =>
        downloadAndStore(
          fakeAdmin,
          "https://169.254.169.254/latest/meta-data",
          "org-1",
          "chan-1",
        ),
      MediaDownloadError,
      "MEDIA_URL_BLOCKED",
    );
    assertEquals(fetchCalled, false, "fetch deve ser bloqueado antes de chamar");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("downloadAndStore: happy path - valid CDN url + image/jpeg + 1MB", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (
    _input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    if (init?.method === "HEAD") {
      return Promise.resolve(
        new Response(null, {
          status: 200,
          headers: {
            "content-length": String(1024 * 1024), // 1MB
            "content-type": "image/jpeg",
          },
        }),
      );
    }
    return Promise.resolve(
      new Response(new Uint8Array(1024 * 1024), {
        headers: { "content-type": "image/jpeg" },
      }),
    );
  };

  try {
    const url = await downloadAndStore(
      fakeAdmin,
      "https://cdn.gupshup.io/foo.jpg",
      "org-1",
      "chan-1",
    );
    assertEquals(url, "https://example/pub");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
