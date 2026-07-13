// Fase 75-02: import de conteúdo de URL na Knowledge Base.
// Reusa o SSRF guard (validateUrl) + scraping (deno_dom) + chunking/embeddings da org.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { DOMParser } from 'https://deno.land/x/deno_dom@v0.1.38/deno-dom-wasm.ts'
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors } from '../_shared/cors.ts'
import { validateUrl, SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { decryptApiKey } from '../_shared/crypto.ts'

const VALID_EMBEDDING_MODELS: readonly string[] = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002']

function chunkText(text: string, size = 1500, overlap = 200): string[] {
  if (text.length <= size) return [text]
  const chunks: string[] = []
  let start = 0
  while (start < text.length) {
    const end = Math.min(start + size, text.length)
    chunks.push(text.slice(start, end))
    if (end >= text.length) break
    start = end - overlap
  }
  return chunks
}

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

/** Extrai texto legível do HTML: remove script/style/nav, normaliza espaços. */
function extractReadableText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc) return ''
  for (const sel of ['script', 'style', 'noscript', 'nav', 'footer', 'header']) {
    doc.querySelectorAll(sel).forEach((el) => (el as unknown as { remove: () => void }).remove())
  }
  const body = doc.querySelector('main') || doc.querySelector('article') || doc.body
  const text = (body?.textContent || '').replace(/\s+/g, ' ').trim()
  return text
}

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    const auth = await verifyJWT(req)
    if (auth.error || !auth.supabaseAdmin) return new Response(JSON.stringify({ success: false, error: auth.error }), { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } })
    const supabase = auth.supabaseAdmin

    const { url, title, orgId } = await req.json()
    if (!url || !orgId) {
      return new Response(JSON.stringify({ success: false, error: 'url e orgId são obrigatórios' }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    const orgAccess = await checkOrgAccess(supabase, auth.user.id, orgId)
    if (orgAccess.error) return new Response(JSON.stringify({ success: false, error: orgAccess.error }), { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } })

    // SSRF guard: bloqueia IPs internos / localhost
    try {
      validateUrl(url, { allowHttp: true })
    } catch (err) {
      if (err instanceof SsrfError) {
        return new Response(JSON.stringify({ success: false, error: `URL bloqueada (SSRF): ${err.message}` }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
      }
      throw err
    }

    // Config da org (key + embedding_model)
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted, embedding_model')
      .eq('org_id', orgId).eq('provider', 'openai').eq('is_active', true)
      .single()
    if (configError || !aiConfig) {
      return new Response(JSON.stringify({ success: false, error: 'Nenhuma config OpenAI ativa para a organização' }), { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const embeddingModel = (aiConfig.embedding_model && VALID_EMBEDDING_MODELS.includes(aiConfig.embedding_model)) ? aiConfig.embedding_model : 'text-embedding-3-small'
    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted)

    // Fetch + scraping (limite de tamanho). ssrfSafeFetch re-valida cada redirect
    // (validateUrl acima só cobre a URL inicial; redirect podia apontar p/ IP interno).
    let pageResp: Response
    try {
      pageResp = await ssrfSafeFetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InboxCRM-KB/1.0)' } }, { allowHttp: true })
    } catch (err) {
      if (err instanceof SsrfError) {
        return new Response(JSON.stringify({ success: false, error: `URL bloqueada (SSRF): ${err.message}` }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
      }
      throw err
    }
    if (!pageResp.ok) {
      return new Response(JSON.stringify({ success: false, error: `Falha ao buscar a URL (HTTP ${pageResp.status})` }), { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const html = await pageResp.text()
    const extractedText = extractReadableText(html)
    if (extractedText.length < 50) {
      return new Response(JSON.stringify({ success: false, error: 'Conteúdo da página vazio ou não extraível.' }), { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    // Flag de chunking (default OFF = 1 embedding truncado, igual process-document)
    const { data: orgRow } = await supabase.from('organizations_crmecoup').select('feature_flags').eq('id', orgId).single()
    const flagVal = orgRow?.feature_flags?.kb_chunking
    const chunkingEnabled = flagVal === true || flagVal === 'true'

    const groupId = crypto.randomUUID()
    const docTitle = title || (() => { try { return new URL(url).hostname } catch { return url } })()
    let kbData: unknown

    if (!chunkingEnabled) {
      const text = extractedText.length > 8000 ? extractedText.substring(0, 8000) : extractedText
      const embedding = await embedText(text, embeddingModel, apiKey)
      const { data, error } = await supabase.from('knowledge_base_crmecoup').insert({
        org_id: orgId, title: docTitle, content: text, embedding,
        source_type: 'url', source_reference: url, metadata_json: { url },
        embedding_model: embeddingModel, document_group_id: groupId, chunk_index: 0, chunk_count: 1,
      }).select().single()
      if (error) throw error
      kbData = data
    } else {
      const chunks = chunkText(extractedText, 1500, 200)
      const rows: Record<string, unknown>[] = []
      for (let i = 0; i < chunks.length; i++) {
        const embedding = await embedText(chunks[i], embeddingModel, apiKey)
        rows.push({
          org_id: orgId, title: docTitle, content: chunks[i], embedding,
          source_type: 'url', source_reference: url, metadata_json: { url },
          embedding_model: embeddingModel, document_group_id: groupId, chunk_index: i, chunk_count: chunks.length,
        })
      }
      const { data, error } = await supabase.from('knowledge_base_crmecoup').insert(rows).select()
      if (error) throw error
      kbData = data?.[0]
    }

    return new Response(JSON.stringify({ success: true, data: kbData, extracted_length: extractedText.length }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('Error importing URL:', error)
    return new Response(JSON.stringify({ success: false, error: sanitizeError(error) }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
  }
})
