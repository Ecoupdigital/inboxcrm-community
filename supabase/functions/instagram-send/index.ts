/* eslint-disable @typescript-eslint/no-explicit-any -- payloads dinamicos (webhooks/tools/supabase); ver convencao do projeto */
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

    const { channel_id, recipient_id, message, media_url, media_type } = await req.json();

    console.log('Instagram Send - Received request:', {
      channel_id,
      recipient_id,
      hasMessage: !!message,
      hasMedia: !!(media_url && media_type)
    });

    // Get channel configuration
    const { data: channel, error: channelError } = await supabaseClient
      .from('channels_crmecoup')
      .select('*')
      .eq('id', channel_id)
      .eq('type', 'ig')
      .eq('is_active', true)
      .single();

    if (channelError || !channel) {
      console.error('Channel not found or error:', channelError);
      return new Response(
        JSON.stringify({ error: 'Canal não encontrado ou inativo' }),
        {
          status: 404,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        }
      );
    }

    const accessToken = channel.config_json.access_token;
    const instagramUserId = channel.config_json.instagram_user_id;

    if (!accessToken || !instagramUserId) {
      console.error('Missing Instagram credentials in channel config');
      return new Response(
        JSON.stringify({ error: 'Configuração do canal incompleta' }),
        {
          status: 500,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        }
      );
    }

    // Send message via Instagram Graph API
    const messageData: any = {
      recipient: {
        id: recipient_id
      }
    };

    // Handle text message
    if (message && !media_url) {
      messageData.message = {
        text: message
      };
    }

    // Handle media message
    // Fase 68-03 INBOX-17: Meta rejeita {attachment, text} juntos.
    // Enviar attachment primeiro, depois text como segundo POST se houver legenda.
    if (media_url && media_type) {
      const attachment: any = {
        type: mapMediaType(media_type),
        payload: {
          url: media_url,
          is_reusable: true
        }
      };

      // Não incluir text junto com attachment — Meta rejeita a combinação
      messageData.message = {
        attachment
      };
    }

    console.log('Sending message to Instagram API:', JSON.stringify(messageData, null, 2));

    const sendInstagramMessage = async (payload: any) => {
      return fetch(
        `https://graph.instagram.com/v21.0/me/messages?access_token=${accessToken}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
    };

    const response = await sendInstagramMessage(messageData);
    const responseData = await response.json();

    if (!response.ok) {
      console.error('Instagram API error:', responseData);
      return new Response(
        JSON.stringify({
          error: 'Erro ao enviar mensagem',
          details: responseData
        }),
        {
          status: response.status,
          headers: { ...corsH, 'Content-Type': 'application/json' }
        }
      );
    }

    console.log('✅ Message (attachment) sent successfully:', responseData.message_id);

    // Se houver legenda, enviar texto como segunda mensagem separada
    if (media_url && media_type && message) {
      const textPayload = {
        recipient: { id: recipient_id },
        message: { text: message }
      };
      const textResponse = await sendInstagramMessage(textPayload);
      const textResponseData = await textResponse.json();
      if (!textResponse.ok) {
        console.warn('⚠️ Caption (text) send failed after attachment:', textResponseData);
        // Não falhar — attachment já foi enviado com sucesso
      } else {
        console.log('✅ Caption (text) sent successfully:', textResponseData.message_id);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message_id: responseData.message_id,
        recipient_id: responseData.recipient_id
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200
      }
    );

  } catch (error) {
    console.error('❌ Instagram Send error:', error);
    return new Response(
      JSON.stringify({
        error: sanitizeError(error)
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 500
      }
    );
  }
});

function mapMediaType(mediaType: string): string {
  const typeMap: Record<string, string> = {
    'image': 'image',
    'video': 'video',
    'audio': 'audio',
    'file': 'file',
    'document': 'file'
  };

  return typeMap[mediaType.toLowerCase()] || 'file';
}
