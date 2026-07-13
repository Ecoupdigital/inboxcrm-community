// Fase 76-08: API pública REST. Auth por API key (header Authorization: Bearer <key>).
// Key é hasheada (sha256) e resolvida via resolve_api_key (service role). Read-only,
// escopado por org. Endpoints: GET /public-api/contacts, GET /public-api/deals.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

    // --- AUTH: Bearer <api_key> ---
    const authHeader = req.headers.get('Authorization') || ''
    const key = authHeader.replace(/^Bearer\s+/i, '').trim()
    if (!key || key.length < 16) return json({ error: 'API key ausente ou inválida' }, 401)

    const keyHash = await sha256Hex(key)
    const { data: resolved, error: resolveErr } = await admin.rpc('resolve_api_key', { p_key_hash: keyHash })
    if (resolveErr) return json({ error: 'auth error' }, 500)
    const row = Array.isArray(resolved) ? resolved[0] : resolved
    if (!row?.org_id) return json({ error: 'API key inválida ou revogada' }, 401)
    const orgId = row.org_id as string

    // SEC-02 (auditoria fatia2): rate limit por org (60/min). Sem isso, uma API key
    // válida podia paginar toda a base de contatos/deals sem throttle (exfiltração).
    const rl = await checkRateLimitPg(admin, orgId, 'public-api', { limit: 60, windowSeconds: 60 })
    if (!rl.allowed) return rateLimitExceededResponse(rl, cors)

    // --- ROUTING ---
    const url = new URL(req.url)
    const resource = url.pathname.split('/').filter(Boolean).pop() // .../public-api/<resource>
    // Input público (internet-facing): sanitiza `limit`. `Number('abc')`=NaN e
    // `Number('-5')`=-5 passavam direto pro `.limit()` (o `?? 50` não pega NaN).
    // Clampa em [1,100], NaN/inválido → 50.
    const rawLimit = Number(url.searchParams.get('limit') ?? 50)
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 100)) : 50

    if (resource === 'contacts') {
      const { data, error } = await admin.from('contacts_crmecoup')
        .select('id, name, phone, email, created_at').eq('org_id', orgId)
        .order('created_at', { ascending: false }).limit(limit)
      if (error) return json({ error: sanitizeError(error) }, 500)
      return json({ data })
    }
    if (resource === 'deals') {
      const { data, error } = await admin.from('deals_crmecoup')
        .select('id, title, value, stage_id, contact_id, created_at').eq('org_id', orgId)
        .order('created_at', { ascending: false }).limit(limit)
      if (error) return json({ error: sanitizeError(error) }, 500)
      return json({ data })
    }
    return json({ error: 'recurso não encontrado. Use /contacts ou /deals' }, 404)
  } catch (e) {
    // BUG-03 (mesmo tema): nao vazar mensagem de erro crua na resposta 500.
    return json({ error: sanitizeError(e) }, 500)
  }
})
