import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { requireCronSecret } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

/**
 * chat-cleanup — hard delete of soft-deleted chat data older than the retention window.
 *
 * Removes rows from conversations_crmecoup and messages_crmecoup where
 * deleted_at is older than RETENTION_DAYS (default: 90 days).
 *
 * Intended to be invoked by pg_cron or an external scheduler (e.g. daily at 3am UTC).
 *
 * Security: requires the CRON_SECRET header. This prevents random callers
 * from triggering destructive cleanup.
 */

const RETENTION_DAYS = 90;

serve(async (req) => {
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

    const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    console.log(`🧹 chat-cleanup: removing data with deleted_at < ${cutoff}`);

    // Step 1: collect conversation IDs to delete (those soft-deleted beyond cutoff)
    const { data: staleConversations, error: fetchConvError } = await supabase
      .from('conversations_crmecoup')
      .select('id')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', cutoff);

    if (fetchConvError) {
      console.error('❌ Error fetching stale conversations:', fetchConvError);
      return new Response(
        JSON.stringify({ error: fetchConvError.message }),
        { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
      );
    }

    const staleIds = (staleConversations || []).map((c) => c.id);
    let conversationsDeleted = 0;
    let messagesDeletedFromConvs = 0;

    if (staleIds.length > 0) {
      // Hard delete messages belonging to stale conversations
      const { error: delMsgErr, count: msgCount } = await supabase
        .from('messages_crmecoup')
        .delete({ count: 'exact' })
        .in('conversation_id', staleIds);

      if (delMsgErr) {
        console.error('❌ Error deleting messages from stale conversations:', delMsgErr);
      } else {
        messagesDeletedFromConvs = msgCount || 0;
      }

      // Hard delete the conversations themselves
      const { error: delConvErr, count: convCount } = await supabase
        .from('conversations_crmecoup')
        .delete({ count: 'exact' })
        .in('id', staleIds);

      if (delConvErr) {
        console.error('❌ Error deleting stale conversations:', delConvErr);
      } else {
        conversationsDeleted = convCount || 0;
      }
    }

    // Step 2: hard delete individual soft-deleted messages (in active conversations)
    const { error: delOrphanErr, count: orphanCount } = await supabase
      .from('messages_crmecoup')
      .delete({ count: 'exact' })
      .not('deleted_at', 'is', null)
      .lt('deleted_at', cutoff);

    if (delOrphanErr) {
      console.error('❌ Error deleting orphan soft-deleted messages:', delOrphanErr);
    }

    const messagesDeletedOrphan = orphanCount || 0;

    const summary = {
      success: true,
      retention_days: RETENTION_DAYS,
      cutoff,
      conversations_deleted: conversationsDeleted,
      messages_deleted_from_conversations: messagesDeletedFromConvs,
      messages_deleted_orphan: messagesDeletedOrphan,
      total_messages_deleted: messagesDeletedFromConvs + messagesDeletedOrphan,
    };

    console.log('✅ chat-cleanup complete:', summary);

    return new Response(JSON.stringify(summary), {
      status: 200,
      headers: { ...corsH, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('❌ chat-cleanup error:', error);
    return new Response(
      JSON.stringify({ error: sanitizeError(error) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } }
    );
  }
});
