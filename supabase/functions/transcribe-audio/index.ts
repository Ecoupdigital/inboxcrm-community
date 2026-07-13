// Fase 76-06: transcrição de áudio (Whisper) + resumo opcional (chat). Sob demanda —
// NÃO envia mensagens, NÃO cria auth. Usa a config OpenAI da org. Aditiva.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts'
import { getCorsHeaders, handleCors } from '../_shared/cors.ts'
import { validateUrl, SsrfError, ssrfSafeFetch } from '../_shared/validate-url.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { decryptApiKey } from '../_shared/crypto.ts'

serve(async (req) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse
  const corsH = getCorsHeaders(req.headers.get('origin'))

  try {
    const auth = await verifyJWT(req)
    if (auth.error || !auth.supabaseAdmin) return new Response(JSON.stringify({ success: false, error: auth.error }), { status: 401, headers: { ...corsH, 'Content-Type': 'application/json' } })
    const supabase = auth.supabaseAdmin

    const { audioUrl, orgId, summarize } = await req.json()
    if (!audioUrl || !orgId) {
      return new Response(JSON.stringify({ success: false, error: 'audioUrl e orgId são obrigatórios' }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    const orgAccess = await checkOrgAccess(supabase, auth.user.id, orgId)
    if (orgAccess.error) return new Response(JSON.stringify({ success: false, error: orgAccess.error }), { status: 403, headers: { ...corsH, 'Content-Type': 'application/json' } })

    // SSRF guard (áudio pode vir de Storage ou do provider)
    try {
      validateUrl(audioUrl, { allowSupabaseStorage: true, allowHttp: true })
    } catch (err) {
      if (err instanceof SsrfError) {
        return new Response(JSON.stringify({ success: false, error: `URL bloqueada (SSRF): ${err.message}` }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
      }
      throw err
    }

    // Config OpenAI da org (Whisper usa a mesma key)
    const { data: aiConfig, error: configError } = await supabase
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted')
      .eq('org_id', orgId).eq('provider', 'openai').eq('is_active', true)
      .single()
    if (configError || !aiConfig) {
      return new Response(JSON.stringify({ success: false, error: 'Nenhuma config OpenAI ativa para a organização' }), { status: 404, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const apiKey = await decryptApiKey(aiConfig.api_key_encrypted)

    // baixar o áudio (limite 25MB = limite do Whisper). ssrfSafeFetch re-valida cada
    // redirect (validateUrl acima só cobre a URL inicial; redirect podia ir p/ IP interno).
    const audioResp = await ssrfSafeFetch(audioUrl, {}, { allowSupabaseStorage: true, allowHttp: true })
    if (!audioResp.ok) {
      return new Response(JSON.stringify({ success: false, error: `Falha ao baixar o áudio (HTTP ${audioResp.status})` }), { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const audioBuf = await audioResp.arrayBuffer()
    if (audioBuf.byteLength > 25 * 1024 * 1024) {
      return new Response(JSON.stringify({ success: false, error: 'Áudio maior que 25MB (limite do Whisper).' }), { status: 413, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }

    // Whisper transcription
    const fileName = (audioUrl.split('?')[0].split('/').pop() || 'audio.ogg')
    const form = new FormData()
    form.append('file', new Blob([audioBuf]), fileName)
    form.append('model', 'whisper-1')
    const whisperResp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: form,
    })
    if (!whisperResp.ok) {
      const err = await whisperResp.text()
      return new Response(JSON.stringify({ success: false, error: `Whisper: ${err.slice(0, 200)}` }), { status: 422, headers: { ...corsH, 'Content-Type': 'application/json' } })
    }
    const whisperData = await whisperResp.json()
    const transcript: string = whisperData.text || ''

    let summary: string | null = null
    if (summarize && transcript.trim().length > 0) {
      const chatResp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          max_tokens: 200,
          messages: [
            { role: 'system', content: 'Resuma o áudio transcrito em 1-2 frases, em português.' },
            { role: 'user', content: transcript.slice(0, 4000) },
          ],
        }),
      })
      if (chatResp.ok) {
        const chatData = await chatResp.json()
        summary = chatData.choices?.[0]?.message?.content ?? null
      }
    }

    return new Response(JSON.stringify({ success: true, transcript, summary }), { headers: { ...corsH, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('Error transcribing audio:', error)
    return new Response(JSON.stringify({ success: false, error: sanitizeError(error) }), { status: 400, headers: { ...corsH, 'Content-Type': 'application/json' } })
  }
})
