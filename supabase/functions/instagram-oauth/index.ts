import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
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
    );

    // PASSO 0a: Validar JWT — resolver o user ANTES de qualquer coisa (fase 66 bug 4)
    const { data: { user }, error: userErr } = await supabaseClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }),
        { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 401 });
    }

    // PASSO 0b: Ler body — org_id obrigatório (fase 66 bug 4)
    const { code, redirect_uri, org_id } = await req.json();

    console.log('Instagram OAuth - Starting validation');
    console.log('Received params:', { code: code?.substring(0, 20) + '...', redirect_uri, org_id });

    // Validar org_id: deve ser UUID v4 válido (regex estrita, rejeita '------------------------------------')
    if (!org_id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org_id)) {
      return new Response(JSON.stringify({ error: 'org_id is required' }),
        { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 400 });
    }

    // PASSO 0c: Validar membership ANTES do token exchange (fase 66 bug 4)
    // RLS de memberships permite ver as próprias linhas via JWT.
    const { data: membership, error: memErr } = await supabaseClient
      .from('memberships_crmecoup')
      .select('org_id')
      .eq('user_id', user.id)
      .eq('org_id', org_id)
      .maybeSingle();

    if (memErr || !membership) {
      console.warn('Membership check failed:', { userId: user.id, org_id, memErr });
      return new Response(JSON.stringify({ error: 'User is not a member of this organization' }),
        { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 403 });
    }

    console.log('✅ Auth + membership validated for user:', user.id, 'org:', membership.org_id);

    // Pegar credenciais do Meta App das variáveis de ambiente
    const metaAppId = Deno.env.get('META_APP_ID');
    const metaAppSecret = Deno.env.get('META_APP_SECRET');

    console.log('Meta credentials check:', {
      hasAppId: !!metaAppId,
      hasAppSecret: !!metaAppSecret,
      appId: metaAppId
    });

    if (!metaAppId || !metaAppSecret) {
      throw new Error('Meta App credentials not configured in Supabase secrets');
    }

    // PASSO 1: Trocar código por short-lived token
    console.log('Step 1: Exchanging code for short-lived token');

    const tokenParams = new URLSearchParams({
      client_id: metaAppId,
      client_secret: metaAppSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirect_uri,
      code: code
    });

    const tokenResponse = await fetch(
      'https://api.instagram.com/oauth/access_token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: tokenParams.toString()
      }
    );

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text();
      console.error('Token exchange error response:', errorText);
      console.error('Token exchange status:', tokenResponse.status);
      throw new Error(`Token exchange failed (${tokenResponse.status}): ${errorText}`);
    }

    const tokenData = await tokenResponse.json();
    console.log('Token response data:', tokenData);

    const shortLivedToken = tokenData.access_token;
    const instagramUserId = tokenData.user_id;

    if (!shortLivedToken || !instagramUserId) {
      console.error('Invalid token response:', tokenData);
      throw new Error('Token response missing access_token or user_id');
    }

    console.log('✅ Short-lived token obtained, Instagram User ID:', instagramUserId);

    // PASSO 2: Converter para long-lived token (60 dias)
    console.log('Step 2: Converting to long-lived token');

    const longLivedResponse = await fetch(
      `https://graph.instagram.com/access_token?` +
      `grant_type=ig_exchange_token&` +
      `client_secret=${metaAppSecret}&` +
      `access_token=${shortLivedToken}`,
      {
        method: 'GET'
      }
    );

    let finalAccessToken = shortLivedToken;
    let expiresIn = 3600; // 1 hora (short-lived)

    if (longLivedResponse.ok) {
      const longLivedData = await longLivedResponse.json();
      console.log('Long-lived token response:', longLivedData);
      finalAccessToken = longLivedData.access_token || shortLivedToken;
      expiresIn = longLivedData.expires_in || 3600;
      console.log('✅ Long-lived token obtained, expires in:', expiresIn, 'seconds');
    } else {
      const errorText = await longLivedResponse.text();
      console.warn('⚠️ Could not get long-lived token:', errorText);
      console.warn('Using short-lived token instead');
    }

    // PASSO 3: Buscar informações da conta Instagram (OPCIONAL - pode falhar se não for Business/Creator)
    console.log('Step 3: Attempting to fetch Instagram account info');
    console.log('Instagram User ID:', instagramUserId);

    let accountData = {
      id: instagramUserId,
      username: null,
      account_type: null
    };

    // Tentar buscar informações da conta (pode falhar se não for Business/Creator)
    try {
      const accountResponse = await fetch(
        `https://graph.instagram.com/${instagramUserId}?fields=id,username,account_type&access_token=${finalAccessToken}`,
        {
          method: 'GET'
        }
      );

      console.log('Account response status:', accountResponse.status);

      if (accountResponse.ok) {
        accountData = await accountResponse.json();
        console.log('✅ Instagram account data:', accountData);
      } else {
        const errorText = await accountResponse.text();
        console.warn('⚠️ Could not fetch account details (account might not be Business/Creator):', errorText);
        console.warn('Continuing with basic data only');
      }
    } catch (error) {
      console.warn('⚠️ Error fetching account details:', error);
      console.warn('Continuing with basic data only');
    }

    // PASSO 4: Salvar canal no banco de dados usando org_id validado pelo membership
    const { data: channel, error: channelError } = await supabaseClient
      .from('channels_crmecoup')
      .insert({
        type: 'ig',
        provider: 'Meta Business',
        is_active: true,
        org_id: membership.org_id,
        config_json: {
          access_token: finalAccessToken,
          instagram_user_id: instagramUserId,
          instagram_username: accountData.username || `ig_${instagramUserId.toString().substring(0, 10)}`,
          account_type: accountData.account_type || 'UNKNOWN',
          token_expires_in: expiresIn,
          token_obtained_at: new Date().toISOString(),
          connected_at: new Date().toISOString()
        }
      })
      .select()
      .single();

    if (channelError) {
      console.error('Error saving channel:', channelError);
      throw new Error('Error saving channel: ' + channelError.message);
    }

    console.log('✅ Channel saved successfully:', channel.id);

    return new Response(
      JSON.stringify({
        success: true,
        channel_id: channel.id,
        instagram_username: accountData.username || `Instagram ${instagramUserId.toString().substring(0, 8)}`,
        account_type: accountData.account_type || 'UNKNOWN'
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200
      }
    );

  } catch (error) {
    console.error('❌ Instagram OAuth error:', error);
    return new Response(
      JSON.stringify({
        error: sanitizeError(error)
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 400
      }
    );
  }
});
