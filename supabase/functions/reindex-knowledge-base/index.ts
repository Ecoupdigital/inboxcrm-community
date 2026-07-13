// Fase 75-02: re-indexação da Knowledge Base ao trocar o embedding_model.
// Docs indexados com modelo diferente do atual ficam fora da busca (fase 65 avisa via
// excluded_by_model, mas não corrige). Este job re-embeda em lote, idempotente, com dry-run.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors } from '../_shared/cors.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { decryptApiKey } from '../_shared/crypto.ts'

const VALID_EMBEDDING_MODELS: readonly string[] = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002']
const BATCH_MAX = 20 // lote máximo por chamada (custo controlado)

async function embedText(text: string, embeddingModel: string, apiKey: string): Promise<number[]> {
  const body: Record<string, unknown> = { model: embeddingModel, input: text }
  if (embeddingModel === 'text-embedding-3-large') body.dimensions = 1536
  const resp = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!resp.ok) throw new Error(`OpenAI API error: ${JSON.stringify(await resp.json())}`)
  const data = await resp.json()
  return data.data[0].embedding
}

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    const auth = await verifyJWT(req)
    if (auth.error || !auth.supabaseAdmin) return new Response(JSON.stringify({ success: false, error: auth.error }), { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } })
    const supabase = auth.supabaseAdmin

    const { orgId, dry_run, limit } = await req.json()
    if (!orgId) return new Response(JSON.stringify({ success: false, error: 'orgId é obrigatório' }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })

    const orgAccess = await checkOrgAccess(supabase, auth.user.id, orgId)
    if (orgAccess.error) return new Response(JSON.stringify({ success: false, error: orgAccess.error }), { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } })

    // Modelo atual da org
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted, embedding_model')
      .eq('org_id', orgId).eq('provider', 'openai').eq('is_active', true)
      .single()
    if (configError || !aiConfig) {
      return new Response(JSON.stringify({ success: false, error: 'Nenhuma config OpenAI ativa para a organização' }), { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const targetModel = (aiConfig.embedding_model && VALID_EMBEDDING_MODELS.includes(aiConfig.embedding_model)) ? aiConfig.embedding_model : 'text-embedding-3-small'

    // Quantos docs estão fora do modelo atual (excluídos da busca)
    const { count: pending } = await supabase
      .from('knowledge_base_crmecoup')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .neq('embedding_model', targetModel)

    // dry_run: só conta, não gasta API
    if (dry_run) {
      return new Response(JSON.stringify({ success: true, dry_run: true, target_model: targetModel, pending: pending ?? 0 }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    const batchSize = Math.min(limit ?? BATCH_MAX, BATCH_MAX)
    const { data: docs, error: docsError } = await supabase
      .from('knowledge_base_crmecoup')
      .select('id, content')
      .eq('org_id', orgId)
      .neq('embedding_model', targetModel)
      .limit(batchSize)
    if (docsError) throw docsError

    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted)
    let reindexed = 0
    for (const doc of docs || []) {
      const text = (doc.content || '').substring(0, 8000)
      if (!text) continue
      const embedding = await embedText(text, targetModel, apiKey)
      const { error: updErr } = await supabase
        .from('knowledge_base_crmecoup')
        .update({ embedding, embedding_model: targetModel })
        .eq('id', doc.id)
        .eq('org_id', orgId)
      if (!updErr) reindexed++
    }

    const remaining = Math.max(0, (pending ?? 0) - reindexed)
    return new Response(JSON.stringify({
      success: true,
      target_model: targetModel,
      reindexed,
      remaining,
      done: remaining === 0,
    }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('Error reindexing KB:', error)
    return new Response(JSON.stringify({ success: false, error: sanitizeError(error) }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
  }
})
