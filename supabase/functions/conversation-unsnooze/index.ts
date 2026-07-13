// conversation-unsnooze: Edge Function que reabre conversas snoozed cujo snoozed_until ja passou.
//
// Para ativar, criar Cron Job no Supabase Dashboard:
// Schedule: * * * * * (a cada minuto)
// HTTP Request: POST https://<project-ref>.supabase.co/functions/v1/conversation-unsnooze
// Header: x-cron-secret: {CRON_SECRET}

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { requireCronSecret } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';

serve(async (req) => {
  // Handle CORS preflight
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;
  const corsH = getCorsHeaders(req.headers.get('origin'));

  try {
    // --- CRON SECRET CHECK (fail-closed) ---
    const cronAuth = requireCronSecret(req);
    if (cronAuth.error || !cronAuth.supabaseAdmin) {
      return errorResponse(cronAuth.error, 401);
    }
    const supabase = cronAuth.supabaseAdmin;

    // Buscar conversas snoozed cujo snoozed_until ja passou
    const now = new Date().toISOString();
    const { data: snoozed, error: fetchError } = await supabase
      .from('conversations_crmecoup')
      .select('id, org_id, snoozed_until')
      .eq('status', 'snoozed')
      .lte('snoozed_until', now)
      .limit(100);

    if (fetchError) {
      console.error('Error fetching snoozed conversations:', fetchError);
      return new Response(
        JSON.stringify({ error: fetchError.message }),
        { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    if (!snoozed || snoozed.length === 0) {
      return new Response(
        JSON.stringify({ unsnooze_count: 0, message: 'No snoozed conversations to unsnooze.' }),
        { headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    let unsnoozedCount = 0;

    for (const conv of snoozed) {
      // Atualizar status para 'open', limpar snoozed_until
      const { error: updateError } = await supabase
        .from('conversations_crmecoup')
        .update({
          status: 'open',
          snoozed_until: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', conv.id);

      if (updateError) {
        console.error(`Error unsnoozing conversation ${conv.id}:`, updateError);
        continue;
      }

      // Inserir activity message
      const { error: msgError } = await supabase
        .from('messages_crmecoup')
        .insert({
          conversation_id: conv.id,
          org_id: conv.org_id,
          direction: 'out',
          body: 'status_changed:snoozed->open',
          status: 'sent',
          message_type: 'activity',
        });

      if (msgError) {
        console.error(`Error inserting activity message for ${conv.id}:`, msgError);
      }

      unsnoozedCount++;
    }

    console.log(`Unsnoozed ${unsnoozedCount} conversations.`);

    return new Response(
      JSON.stringify({ unsnooze_count: unsnoozedCount }),
      { headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    console.error('Unexpected error in conversation-unsnooze:', err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});
