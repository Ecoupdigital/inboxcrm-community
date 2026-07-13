import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { handleCors, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

interface RequestBody {
  org_id: string;
  confirmation: string;
}

Deno.serve(async (req) => {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;

  const origin = req.headers.get('origin');

  try {
    // --- Auth ---
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return errorResponse('Authorization required', 401, origin);

    const userClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // --- Get current user ---
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) return errorResponse('Usuario nao autenticado', 401, origin);

    // --- Parse body ---
    const body: RequestBody = await req.json().catch(() => ({} as RequestBody));
    const { org_id, confirmation } = body;

    if (!org_id) return errorResponse('Campo obrigatorio: org_id', 400, origin);
    if (!confirmation) return errorResponse('Campo obrigatorio: confirmation', 400, origin);

    // --- Verify role: ONLY owner or super admin ---
    const { data: membership } = await serviceClient
      .from('memberships_crmecoup')
      .select('role')
      .eq('user_id', user.id)
      .eq('org_id', org_id)
      .maybeSingle();

    let isOwner = membership?.role === 'owner';

    // Check super admin
    if (!isOwner) {
      const { data: superAdmin } = await serviceClient
        .from('super_admins_crmecoup')
        .select('id')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle();

      if (superAdmin) {
        isOwner = true;
      }
    }

    if (!isOwner) {
      return errorResponse('Apenas o proprietario da organizacao pode executar esta acao', 403, origin);
    }

    // --- Verify org exists and confirmation matches ---
    const { data: org, error: orgErr } = await serviceClient
      .from('organizations_crmecoup')
      .select('id, name')
      .eq('id', org_id)
      .single();

    if (orgErr || !org) return errorResponse('Organizacao nao encontrada', 404, origin);

    if (confirmation.trim().toLowerCase() !== org.name.trim().toLowerCase()) {
      return errorResponse('Nome da organizacao nao confere. Digite o nome exato para confirmar.', 400, origin);
    }

    console.log(`[reset-organization] Starting reset for org "${org.name}" (${org_id}) by user ${user.id}`);

    const deleted: Record<string, number> = {};

    // 1. Delete messages (via conversations of this org's channels)
    const { data: channels } = await serviceClient
      .from('channels_crmecoup')
      .select('id')
      .eq('org_id', org_id);
    const channelIds = (channels || []).map((c: { id: string }) => c.id);

    if (channelIds.length > 0) {
      const { data: conversations } = await serviceClient
        .from('conversations_crmecoup')
        .select('id')
        .in('channel_id', channelIds);
      const conversationIds = (conversations || []).map((c: { id: string }) => c.id);

      if (conversationIds.length > 0) {
        // Delete messages in batches to avoid query size limits
        let totalMessages = 0;
        for (let i = 0; i < conversationIds.length; i += 100) {
          const batch = conversationIds.slice(i, i + 100);
          const { count } = await serviceClient
            .from('messages_crmecoup')
            .delete({ count: 'exact' })
            .in('conversation_id', batch);
          totalMessages += count || 0;
        }
        deleted.messages = totalMessages;
        console.log(`[reset-organization] Deleted ${totalMessages} messages`);

        // Fase 68-02: campaign_messages_crmecoup foi dropada (tabela fantasma, nunca populada pelo motor real)
        // campaign_id agora fica em messages_crmecoup — sem FK extra a remover antes de conversations

        // 2b. Delete conversations
        const { count: convCount } = await serviceClient
          .from('conversations_crmecoup')
          .delete({ count: 'exact' })
          .in('channel_id', channelIds);
        deleted.conversations = convCount || 0;
        console.log(`[reset-organization] Deleted ${deleted.conversations} conversations`);
      } else {
        deleted.messages = 0;
        deleted.conversations = 0;
      }
    } else {
      deleted.messages = 0;
      deleted.conversations = 0;
    }

    // 3. Delete automation node executions
    const { data: automations } = await serviceClient
      .from('automations_crmecoup')
      .select('id')
      .eq('org_id', org_id);
    const automationIds = (automations || []).map((a: { id: string }) => a.id);

    if (automationIds.length > 0) {
      const { data: executions } = await serviceClient
        .from('automation_executions_crmecoup')
        .select('id')
        .in('automation_id', automationIds);
      const executionIds = (executions || []).map((e: { id: string }) => e.id);

      if (executionIds.length > 0) {
        let totalNodeExecs = 0;
        for (let i = 0; i < executionIds.length; i += 100) {
          const batch = executionIds.slice(i, i + 100);
          const { count } = await serviceClient
            .from('automation_node_executions_crmecoup')
            .delete({ count: 'exact' })
            .in('execution_id', batch);
          totalNodeExecs += count || 0;
        }
        deleted.automation_node_executions = totalNodeExecs;
        console.log(`[reset-organization] Deleted ${totalNodeExecs} automation node executions`);
      } else {
        deleted.automation_node_executions = 0;
      }

      // 4. Delete automation executions
      const { count: execCount } = await serviceClient
        .from('automation_executions_crmecoup')
        .delete({ count: 'exact' })
        .in('automation_id', automationIds);
      deleted.automation_executions = execCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.automation_executions} automation executions`);

      // 5. Delete automation edges
      const { count: edgeCount } = await serviceClient
        .from('automation_edges_crmecoup')
        .delete({ count: 'exact' })
        .in('automation_id', automationIds);
      deleted.automation_edges = edgeCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.automation_edges} automation edges`);

      // 6. Delete automation nodes
      const { count: nodeCount } = await serviceClient
        .from('automation_nodes_crmecoup')
        .delete({ count: 'exact' })
        .in('automation_id', automationIds);
      deleted.automation_nodes = nodeCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.automation_nodes} automation nodes`);

      // 7. Delete automations
      const { count: autoCount } = await serviceClient
        .from('automations_crmecoup')
        .delete({ count: 'exact' })
        .eq('org_id', org_id);
      deleted.automations = autoCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.automations} automations`);
    } else {
      deleted.automation_node_executions = 0;
      deleted.automation_executions = 0;
      deleted.automation_edges = 0;
      deleted.automation_nodes = 0;
      deleted.automations = 0;
    }

    // 8. Delete deals (via pipelines of this org)
    const { data: pipelines } = await serviceClient
      .from('pipelines_crmecoup')
      .select('id')
      .eq('org_id', org_id);
    const pipelineIds = (pipelines || []).map((p: { id: string }) => p.id);

    if (pipelineIds.length > 0) {
      const { count: dealCount } = await serviceClient
        .from('deals_crmecoup')
        .delete({ count: 'exact' })
        .in('pipeline_id', pipelineIds);
      deleted.deals = dealCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.deals} deals`);
    } else {
      deleted.deals = 0;
    }

    // 9. Delete contacts
    const { count: contactCount } = await serviceClient
      .from('contacts_crmecoup')
      .delete({ count: 'exact' })
      .eq('org_id', org_id);
    deleted.contacts = contactCount || 0;
    console.log(`[reset-organization] Deleted ${deleted.contacts} contacts`);

    // 10. Delete campaigns BEFORE channels (channels CASCADE-deletes campaigns)
    const { count: campaignCount } = await serviceClient
      .from('campaigns_crmecoup')
      .delete({ count: 'exact' })
      .eq('org_id', org_id);
    deleted.campaigns = campaignCount || 0;
    console.log(`[reset-organization] Deleted ${deleted.campaigns} campaigns`);

    // 10b. Delete boosts
    const { count: boostCount } = await serviceClient
      .from('boosts_crmecoup')
      .delete({ count: 'exact' })
      .eq('org_id', org_id);
    deleted.boosts = boostCount || 0;
    console.log(`[reset-organization] Deleted ${deleted.boosts} boosts`);

    // 11. Delete channels (also handle UazAPI instance deletion)
    if (channelIds.length > 0) {
      const serverUrl = Deno.env.get('UAZAPI_SERVER_URL');
      const adminToken = Deno.env.get('UAZAPI_ADMIN_TOKEN');

      for (const ch of (channels || [])) {
        const fullChannel = await serviceClient
          .from('channels_crmecoup')
          .select('config_json, provider, type')
          .eq('id', ch.id)
          .single();

        if (fullChannel.data) {
          const config = fullChannel.data.config_json as Record<string, unknown>;
          const isUazApi = fullChannel.data.provider === 'UazAPI' && fullChannel.data.type === 'whatsapp';

          if (isUazApi && config?.instance_name && serverUrl && adminToken) {
            try {
              console.log(`[reset-organization] Deleting UazAPI instance: ${config.instance_name}`);
              await fetch(`${serverUrl}/instance/delete`, {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  'admintoken': adminToken,
                },
                body: JSON.stringify({ name: config.instance_name }),
              });
            } catch (e) {
              console.error(`[reset-organization] Failed to delete UazAPI instance: ${e}`);
              // Continue — don't block reset because of UazAPI
            }
          }
        }
      }

      const { count: channelCount } = await serviceClient
        .from('channels_crmecoup')
        .delete({ count: 'exact' })
        .eq('org_id', org_id);
      deleted.channels = channelCount || 0;
      console.log(`[reset-organization] Deleted ${deleted.channels} channels`);
    } else {
      deleted.channels = 0;
    }

    // 12. Delete AI conversation history
    const { count: aiHistoryCount } = await serviceClient
      .from('ai_conversation_history_crmecoup')
      .delete({ count: 'exact' })
      .eq('org_id', org_id);
    deleted.ai_conversation_history = aiHistoryCount || 0;
    console.log(`[reset-organization] Deleted ${deleted.ai_conversation_history} AI conversation history records`);

    // 13. Delete knowledge base
    const { count: kbCount } = await serviceClient
      .from('knowledge_base_crmecoup')
      .delete({ count: 'exact' })
      .eq('org_id', org_id);
    deleted.knowledge_base = kbCount || 0;
    console.log(`[reset-organization] Deleted ${deleted.knowledge_base} knowledge base records`);

    console.log(`[reset-organization] Reset complete for org "${org.name}"`, deleted);

    return jsonResponse({ success: true, deleted }, 200, origin);
  } catch (error) {
    console.error('[reset-organization] Error:', error);
    return errorResponse(sanitizeError(error), 500, origin);
  }
});
