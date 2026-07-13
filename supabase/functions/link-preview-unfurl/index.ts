// =====================================================
// LINK PREVIEW UNFURL - Supabase Edge Function
// Fetch OG metadata from URLs and update message record
// =====================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { DOMParser } from 'https://deno.land/x/deno_dom@v0.1.38/deno-dom-wasm.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';
import { SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts';

interface UnfurlRequest {
  message_id: string;
  urls: string[];
  org_id: string;
}

interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  site_name: string | null;
  fetched_at: string;
}

async function fetchOGMetadata(url: string): Promise<LinkPreview | null> {
  try {
    // SSRF protection: valida a URL E cada redirect (ssrfSafeFetch re-valida cada hop;
    // antes, validateUrl só checava a URL inicial e redirect:'follow' seguia p/ alvo interno).
    const response = await ssrfSafeFetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; InboxCRM-Bot/1.0)',
      },
    });

    if (response.status !== 200) {
      console.warn(`[LinkPreview] Non-200 status for ${url}: ${response.status}`);
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) {
      console.warn(`[LinkPreview] Non-HTML content-type for ${url}: ${contentType}`);
      return null;
    }

    const html = (await response.text()).slice(0, 100_000);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (!doc) {
      console.warn(`[LinkPreview] Failed to parse HTML for ${url}`);
      return null;
    }

    const title =
      doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
      doc.querySelector('title')?.textContent ||
      null;

    const description =
      doc.querySelector('meta[property="og:description"]')?.getAttribute('content') ||
      doc.querySelector('meta[name="description"]')?.getAttribute('content') ||
      null;

    let image =
      doc.querySelector('meta[property="og:image"]')?.getAttribute('content') ||
      null;

    const siteName =
      doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content') ||
      new URL(url).hostname;

    // Resolve relative image URLs
    if (image && !image.startsWith('http')) {
      try {
        image = new URL(image, url).href;
      } catch {
        image = null;
      }
    }

    return {
      url,
      title,
      description,
      image,
      site_name: siteName,
      fetched_at: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof SsrfError) {
      console.warn(`[LinkPreview] SSRF blocked for ${url}: ${err.message}`);
      return null;
    }
    console.warn(`[LinkPreview] Error fetching ${url}:`, err);
    return null;
  }
}

serve(async (req) => {
  // Handle CORS preflight
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;
  const corsH = getCorsHeaders(req.headers.get('origin'));

  try {
    // --- AUTH CHECK ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401);
    }

    const body: UnfurlRequest = await req.json();

    // Validate request
    if (!body.message_id || !body.org_id) {
      return errorResponse('message_id and org_id are required', 400);
    }

    // --- ORG ACCESS CHECK ---
    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, body.org_id);
    if (orgAccess.error) {
      return errorResponse(orgAccess.error, 403);
    }

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // SSRF-protegido mas ainda faz outbound; protege contra abuso de unfurl.
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, body.org_id, 'link-preview-unfurl', {
      limit: 120,
      windowSeconds: 60,
    });
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH);
    }

    if (!Array.isArray(body.urls) || body.urls.length === 0) {
      return new Response(
        JSON.stringify({ previews: [] }),
        { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    // Truncate to max 3 URLs
    const urls = body.urls.slice(0, 3);

    // Fetch OG metadata for each URL in parallel
    const results = await Promise.all(urls.map(fetchOGMetadata));

    // Filter out nulls (failed fetches)
    const previews: LinkPreview[] = results.filter(
      (r): r is LinkPreview => r !== null
    );

    // Fase 68-03 INBOX-14: sempre persistir link_preview (mesmo vazio) para
    // evitar re-unfurl eterno quando a URL não produz preview.
    // Também adicionar .eq('org_id', body.org_id) para bloquear escrita cross-tenant.
    {
      const supabase = auth.supabaseAdmin;
      // deno check: auth.supabaseAdmin e tipado como possivelmente null;
      // apos o guard de auth.error acima esta sempre setado. Guard defensivo.
      if (!supabase) return new Response(JSON.stringify({ error: "auth: missing admin client" }), { status: 500, headers: { "Content-Type": "application/json" } });

      const { data: updatedRows, error: updateError } = await supabase
        .from('messages_crmecoup')
        .update({ link_preview: previews.length > 0 ? previews : [] })
        .eq('id', body.message_id)
        .eq('org_id', body.org_id)
        .select('id');

      if (updateError) {
        console.warn(`[LinkPreview] DB update failed for message ${body.message_id}:`, updateError);
      } else if (!updatedRows || updatedRows.length === 0) {
        console.warn(`[LinkPreview] Message ${body.message_id} not found in org ${body.org_id} — cross-tenant write blocked`);
        return new Response(
          JSON.stringify({ error: 'message not found in org', previews: [] }),
          { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(
      JSON.stringify({ previews }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('[LinkPreview] Unhandled error:', err);
    return new Response(
      JSON.stringify({ error: 'Internal server error', previews: [] }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});
