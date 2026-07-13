import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { extractText, getDocumentProxy } from 'npm:unpdf'
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts'
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts'
import { validateUrl, SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { decryptApiKey } from '../_shared/crypto.ts'

// Modelos suportados: mesma lista que ai-embeddings usa (backward-compat com configs existentes)
const VALID_EMBEDDING_MODELS: readonly string[] = ["text-embedding-3-small", "text-embedding-3-large", "text-embedding-ada-002"]
type EmbeddingModel = string

// Fase 75-02: divide texto longo em chunks com overlap (busca acha trecho do meio).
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

// Fase 75-02: geração de embedding reutilizável (1 chamada por chunk).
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
    // --- AUTH CHECK ---
    const auth = await verifyJWT(req)
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401)
    }

    const supabase = auth.supabaseAdmin

    const { fileUrl, fileName, orgId, sourceType, metadata } = await req.json()

    // --- ORG ACCESS CHECK ---
    const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, orgId)
    if (orgAccess.error) {
      return errorResponse(orgAccess.error, 403)
    }

    // --- CONFIG DA ORG (key + embedding_model) ---
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted, embedding_model')
      .eq('org_id', orgId).eq('provider', 'openai').eq('is_active', true)
      .single()
    if (configError || !aiConfig) {
      return new Response(
        JSON.stringify({ success: false, error: 'No active OpenAI configuration found for organization' }),
        { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } }
      )
    }
    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted)
    const embeddingModel: EmbeddingModel = (
      aiConfig.embedding_model && (VALID_EMBEDDING_MODELS as readonly string[]).includes(aiConfig.embedding_model)
        ? aiConfig.embedding_model as EmbeddingModel
        : 'text-embedding-3-small'
    )

    // --- RATE LIMIT LAYER 2 (persistent) — Phase 21 WL-21-05 ---
    // Document processing e pesado (CPU + IO); limite baixo.
    const rlPg = await checkRateLimitPg(auth.supabaseAdmin, orgId, 'process-document', {
      limit: 30,
      windowSeconds: 60,
    })
    if (!rlPg.allowed) {
      return rateLimitExceededResponse(rlPg, corsH)
    }

    // SSRF protection: validate fileUrl before fetching
    // allowSupabaseStorage: true because fileUrl often points to Supabase Storage (same project)
    try {
      validateUrl(fileUrl, { allowSupabaseStorage: true, allowHttp: true })
    } catch (err) {
      if (err instanceof SsrfError) {
        return new Response(
          JSON.stringify({ success: false, error: `File URL blocked (SSRF protection): ${err.message}` }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }
      throw err
    }

    // 1. Download do arquivo (with size limit). ssrfSafeFetch re-valida cada redirect
    // (validateUrl acima só cobre a URL inicial; redirect podia apontar p/ IP interno).
    console.log('Downloading file:', fileUrl)
    let fileResponse: Response
    try {
      fileResponse = await ssrfSafeFetch(fileUrl, {}, { allowSupabaseStorage: true, allowHttp: true })
    } catch (err) {
      if (err instanceof SsrfError) {
        return new Response(
          JSON.stringify({ success: false, error: `File URL blocked (SSRF protection): ${err.message}` }),
          { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }
      throw err
    }
    const contentLength = fileResponse.headers.get('content-length')
    const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50MB
    if (contentLength && parseInt(contentLength, 10) > MAX_FILE_SIZE) {
      return new Response(JSON.stringify({ error: 'File too large (max 50MB)' }), {
        status: 413,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      })
    }
    const fileBlob = await fileResponse.arrayBuffer()
    if (fileBlob.byteLength > MAX_FILE_SIZE) {
      return new Response(JSON.stringify({ error: 'File too large (max 50MB)' }), {
        status: 413,
        headers: { ...corsH, 'Content-Type': 'application/json' }
      })
    }

    // 2. Extrair texto baseado no tipo
    let extractedText = ''
    const fileExt = fileName.toLowerCase().split('.').pop()

    if (fileExt === 'pdf') {
      // Processar PDF com unpdf (extrai texto real)
      let pdfText = ''
      let totalPages = 0
      try {
        const pdf = await getDocumentProxy(new Uint8Array(fileBlob))
        const extracted = await extractText(pdf, { mergePages: true })
        totalPages = extracted.totalPages
        pdfText = typeof extracted.text === 'string' ? extracted.text : String(extracted.text ?? '')
      } catch (pdfErr) {
        console.error('PDF parse failed:', pdfErr)
        return new Response(
          JSON.stringify({ success: false, error: 'PDF invalido ou corrompido: nao foi possivel ler o arquivo.' }),
          { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }
      const normalized = pdfText.replace(/\s+/g, ' ').trim()
      if (normalized.length < 20) {
        return new Response(
          JSON.stringify({ success: false, error: `PDF sem texto extraivel (${totalPages} pagina(s)). Se for digitalizado/imagem, use a entrada manual.` }),
          { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }
      extractedText = pdfText.trim()

    } else if (fileExt === 'txt') {
      // Processar TXT
      const decoder = new TextDecoder('utf-8')
      extractedText = decoder.decode(fileBlob)

    } else if (fileExt === 'docx') {
      // Fase 75-02: extrair texto de DOCX (mammoth, mesmo padrão npm: do unpdf)
      try {
        const mammoth = await import('npm:mammoth')
        const result = await mammoth.extractRawText({ arrayBuffer: fileBlob })
        extractedText = (result?.value || '').trim()
      } catch (docxErr) {
        console.error('DOCX parse failed:', docxErr)
        return new Response(
          JSON.stringify({ success: false, error: 'DOCX inválido ou não foi possível ler o arquivo.' }),
          { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }
      if (extractedText.length < 20) {
        return new Response(
          JSON.stringify({ success: false, error: 'DOCX sem texto extraível.' }),
          { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } }
        )
      }

    } else {
      throw new Error(`Formato não suportado: ${fileExt}`)
    }

    // Fase 75-02: chunking gated por feature flag kb_chunking (default OFF).
    // Flag OFF = comportamento atual (trunca 8000, 1 embedding, 1 row). Flag ON = N chunks.
    const { data: orgRow } = await supabase
      .from('organizations_crmecoup').select('feature_flags').eq('id', orgId).single()
    const flagVal = orgRow?.feature_flags?.kb_chunking
    const chunkingEnabled = flagVal === true || flagVal === 'true'

    const groupId = crypto.randomUUID()
    let kbData: unknown

    if (!chunkingEnabled) {
      // Path atual: trunca 8000, 1 embedding, 1 row (+ campos de chunk = 1 chunk implícito)
      let text = extractedText
      if (text.length > 8000) {
        text = text.substring(0, 8000)
        console.warn('Texto truncado para 8000 caracteres')
      }
      console.log(`Generating embedding with model ${embeddingModel}...`)
      const embedding = await embedText(text, embeddingModel, apiKey)
      const { data, error: kbError } = await supabase
        .from('knowledge_base_crmecoup')
        .insert({
          org_id: orgId, title: fileName, content: text, embedding,
          source_type: sourceType, source_reference: fileName, metadata_json: metadata || {},
          embedding_model: embeddingModel,
          document_group_id: groupId, chunk_index: 0, chunk_count: 1,
        })
        .select().single()
      if (kbError) throw kbError
      kbData = data
    } else {
      // Path chunking: N rows com overlap, mesmo document_group_id (1 embedding por chunk).
      const chunks = chunkText(extractedText, 1500, 200)
      console.log(`Chunking ON: ${chunks.length} chunks, model ${embeddingModel}`)
      const rows: Record<string, unknown>[] = []
      for (let i = 0; i < chunks.length; i++) {
        const embedding = await embedText(chunks[i], embeddingModel, apiKey)
        rows.push({
          org_id: orgId, title: fileName, content: chunks[i], embedding,
          source_type: sourceType, source_reference: fileName, metadata_json: metadata || {},
          embedding_model: embeddingModel,
          document_group_id: groupId, chunk_index: i, chunk_count: chunks.length,
        })
      }
      const { data, error: kbError } = await supabase
        .from('knowledge_base_crmecoup').insert(rows).select()
      if (kbError) throw kbError
      kbData = data?.[0]
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: kbData,
        extracted_length: extractedText.length,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    )
  } catch (error) {
    console.error('Error processing document:', error)
    return new Response(
      JSON.stringify({
        success: false,
        error: sanitizeError(error),
      }),
      {
        status: 400,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      }
    )
  }
})
