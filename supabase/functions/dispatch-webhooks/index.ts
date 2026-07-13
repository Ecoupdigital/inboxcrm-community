// Fase 76-08 (webhooks): dispara POST para os webhooks de saída ativos de uma org/evento.
// Chamado por triggers DB (verifyJWTOrCron) ou outras edge functions. SSRF guard nas URLs.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { verifyJWTOrCron } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors } from '../_shared/cors.ts'
import { SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    const auth = await verifyJWTOrCron(req)
    if (auth.error || !auth.supabaseAdmin) return new Response(JSON.stringify({ success: false, error: auth.error }), { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } })
    const supabase = auth.supabaseAdmin

    // SEC (spoofing cross-org): org_id/event/payload vêm do BODY. verifyJWTOrCron aceita qualquer
    // JWT; sem este gate, um usuário autenticado POSTaria um evento FORJADO ({event, org_id alheio,
    // data: <atacante>}) → entregue aos webhooks de saída de OUTRA org, disparando integração/
    // automação downstream dela com dado falso. Esta função é invocada SÓ por trigger DB
    // (20260614120000, service_role) — não há caller JWT legítimo. Cron/service-only.
    if (auth.source === 'jwt') {
      return new Response(JSON.stringify({ success: false, error: 'Forbidden: internal dispatcher (cron/service only)' }), { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    const { org_id, event, payload } = await req.json()
    if (!org_id || !event) {
      return new Response(JSON.stringify({ success: false, error: 'org_id e event são obrigatórios' }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    // SEC-05 (auditoria fatia2): defesa-em-profundidade — valida formato UUID do
    // org_id antes de usar na query (mesmo com bind do PostgREST), espelhando
    // ai-chat-with-tools/automation-webhook.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!UUID_RE.test(String(org_id))) {
      return new Response(JSON.stringify({ success: false, error: 'org_id inválido' }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    const { data: hooks, error } = await supabase
      .from('org_webhooks_crmecoup')
      .select('id, url')
      .eq('org_id', org_id).eq('event', event).eq('is_active', true)
    if (error) throw error

    let delivered = 0
    let blocked = 0
    let failed = 0
    for (const hook of hooks || []) {
      try {
        // ssrfSafeFetch valida a URL E re-valida cada redirect (antes: validateUrl só
        // cobria a URL inicial e o fetch seguia redirect p/ IP interno — bypass SSRF
        // da mesma classe do #229/#230). hook.url é configurada pela ORG → sink direto.
        const resp = await ssrfSafeFetch(hook.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Event': event },
          body: JSON.stringify({ event, org_id, data: payload ?? {}, sent_at: new Date().toISOString() }),
        }, { allowHttp: false }) // só https externo, bloqueia IP interno (inicial + cada redirect)
        if (resp.ok) delivered++
        else failed++
      } catch (e) {
        // SsrfError = URL ou algum redirect aponta p/ interno → bloqueado (não é falha de rede).
        if (e instanceof SsrfError) { blocked++; continue }
        failed++
      }
    }

    return new Response(JSON.stringify({ success: true, event, total: hooks?.length ?? 0, delivered, blocked, failed }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('Error dispatching webhooks:', error)
    return new Response(JSON.stringify({ success: false, error: sanitizeError(error) }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
  }
})
