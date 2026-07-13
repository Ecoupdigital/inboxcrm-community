// @deprecated — Use list-ai-models instead. This function is kept for backward compatibility.
// It will be removed in a future phase.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { getCorsHeaders } from '../_shared/cors.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'
import { decryptApiKey } from '../_shared/crypto.ts'

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'))

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsH })
  }

  // Only accept POST requests
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      {
        status: 405,
        headers: { ...corsH, 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' },
      }
    );
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: { Authorization: req.headers.get('Authorization')! },
        },
      }
    )

    // Verificar autenticação
    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser()

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 401,
      })
    }

    const { org_id } = await req.json()

    if (!org_id) {
      return new Response(JSON.stringify({ error: 'org_id is required' }), {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 400,
      })
    }

    // Verify user has access to this org
    const { data: membership } = await supabaseClient
      .from('memberships_crmecoup')
      .select('id')
      .eq('user_id', user.id)
      .eq('org_id', org_id)
      .maybeSingle()

    if (!membership) {
      return new Response(JSON.stringify({ error: 'Access denied to this organization' }), {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 403,
      })
    }

    // Buscar OpenAI API key das configurações da organização
    const { data: configData, error: configError } = await supabaseClient
      .from('ai_configurations_crmecoup')
      .select('api_key_encrypted')
      .eq('org_id', org_id)
      .eq('provider', 'openai')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .single()

    if (configError || !configData?.api_key_encrypted) {
      return new Response(
        JSON.stringify({ error: 'OpenAI API key not configured for this organization. Please configure it in AI Settings.' }),
        {
          headers: { ...corsH, 'Content-Type': 'application/json' },
          status: 400,
        }
      )
    }

    const apiKey = await decryptApiKey(configData.api_key_encrypted);

    // Buscar modelos da OpenAI
    const openaiResponse = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    })

    if (!openaiResponse.ok) {
      const errorData = await openaiResponse.json()
      console.error('OpenAI API error:', errorData)
      return new Response(
        JSON.stringify({ error: 'Failed to fetch models from OpenAI', details: errorData }),
        {
          headers: { ...corsH, 'Content-Type': 'application/json' },
          status: openaiResponse.status,
        }
      )
    }

    const modelsData = await openaiResponse.json()

    return new Response(JSON.stringify({ models: modelsData.data }), {
      headers: { ...corsH, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    console.error('Error in list-openai-models function:', error)
    return new Response(JSON.stringify({ error: sanitizeError(error) }), {
      headers: { ...corsH, 'Content-Type': 'application/json' },
      status: 500,
    })
  }
})
