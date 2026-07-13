// supabase/functions/boosts-process/index.ts
/**
 * POST /functions/v1/boosts-process
 * Motor de impulsos (CAMP-07 / F63-04).
 *
 * Autenticacao: verifyJWTOrCron — aceita user JWT (kick do startBoost),
 * service role JWT (invoke interno) ou x-cron-secret (pg_cron tick 1x/min).
 *
 * Acoes aceitas no body (73-001):
 *   { boost_id?, action?: 'resume' | 'cancel' }
 *
 * Fluxo por invocacao (budget global: 50s):
 *   1. Busca boosts com status='running' (ate 2 por tick; ou boost_id explícito).
 *   2. Por boost:
 *      a. fail_stale_boost_leads — devolve leads 'processing' ha >5min ao estado 'failed'
 *      b. Se flag ON: retry_failed_boost_leads — re-fila failed com backoff
 *      c. Verifica status do boost e da automacao vinculada.
 *      d. claim_boost_leads — pick atomico (FOR UPDATE SKIP LOCKED) de um lote.
 *      e. Por lead: busca contato, invoca automation-executor com context.contact,
 *         marca lead success/failed/skipped (com attempts++ se flag ON).
 *      f. recount_boost_progress — atualiza contadores e completa o boost se necessario.
 *
 * PAUSA: pauseBoost faz UPDATE status='paused' com filtro running-only (bug corrigido
 *   em useBoosts.ts). claim_boost_leads filtra WHERE boost.status='running'.
 *   Leads ja claimados ('processing') no tick corrente terminam normalmente.
 *
 * BUDGET vs DELAY: lead claimado ('processing') nao processado por estouro de budget
 *   fica para o fail_stale_boost_leads do proximo tick (janela de graca: 5min).
 *
 * REGRA DE OURO: este worker NAO envia mensagem. A automacao escolhida decide
 *   o efeito. Provas usam automacao [E2E] inofensiva (add_tag).
 *
 * Response 200: { processed_boosts, leads_ok, leads_failed, elapsed_ms }
 * Response 401: { error: 'Unauthorized...' }
 * Response 500: { error: <sanitized> }
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders } from '../_shared/cors.ts';
import { getPhoneVariations } from '../_shared/phone.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';

const BUDGET_MS = 50_000;

// =====================================================
// Helper: le feature flag campaigns_unified_engine da org
// =====================================================
async function isUnifiedEngineEnabled(admin: SupabaseClient, orgId: string): Promise<boolean> {
  try {
    const { data } = await admin
      .from('organizations_crmecoup')
      .select('feature_flags')
      .eq('id', orgId)
      .maybeSingle();
    return data?.feature_flags?.campaigns_unified_engine === true;
  } catch {
    return false;
  }
}

// =====================================================
// Helper: marca resultado de um lead
// =====================================================
async function markLead(
  admin: SupabaseClient,
  leadId: string,
  status: 'success' | 'failed' | 'skipped',
  errorMessage: string | null,
): Promise<void> {
  const { error } = await admin
    .from('boost_leads_crmecoup')
    .update({
      status,
      error_message: errorMessage,
      processed_at: new Date().toISOString(),
    })
    .eq('id', leadId);

  if (error) {
    console.error(`[boosts-process] markLead(${leadId}, ${status}) error:`, error.message);
  }
}

// =====================================================
// Helper: marca lead failed com attempts++ (flag ON)
// =====================================================
async function markLeadFailed(
  admin: SupabaseClient,
  leadId: string,
  errorMessage: string,
  currentAttempts: number,
  unified: boolean,
): Promise<void> {
  if (unified) {
    const nextAttempts = currentAttempts + 1;
    const nextRetryAt = new Date(Date.now() + nextAttempts * 2 * 60_000).toISOString();
    await admin
      .from('boost_leads_crmecoup')
      .update({
        status: 'failed',
        error_message: errorMessage,
        processed_at: new Date().toISOString(),
        attempts: nextAttempts,
        next_retry_at: nextRetryAt,
      })
      .eq('id', leadId);
  } else {
    await markLead(admin, leadId, 'failed', errorMessage);
  }
}

// =====================================================
// Helper: marca boost como failed + skips leads pending
// =====================================================
async function failBoost(
  admin: SupabaseClient,
  boostId: string,
  reason: string,
): Promise<void> {
  await admin
    .from('boosts_crmecoup')
    .update({ status: 'failed', completed_at: new Date().toISOString() })
    .eq('id', boostId);

  await admin
    .from('boost_leads_crmecoup')
    .update({ status: 'skipped', error_message: reason, processed_at: new Date().toISOString() })
    .eq('boost_id', boostId)
    .eq('status', 'pending');

  console.log(`[boosts-process] boost ${boostId} failed: ${reason}`);
}

// =====================================================
// serve()
// =====================================================
serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsH = getCorsHeaders(origin);

  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  try {
    // --- AUTH: verifyJWTOrCron ---
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return new Response(JSON.stringify({ error: auth.error }), {
        status: 401,
        headers: { ...corsH, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = auth.supabaseAdmin as SupabaseClient;

    const body = await req.json().catch(() => ({}));
    const { boost_id: boostIdFromBody, action } = body as { boost_id?: string; action?: string };

    // Se source=jwt, verificar acesso a org do boost
    if (auth.source === 'jwt' && auth.user && boostIdFromBody) {
      const { data: boostRow } = await supabaseAdmin
        .from('boosts_crmecoup')
        .select('org_id')
        .eq('id', boostIdFromBody)
        .maybeSingle();

      if (boostRow?.org_id) {
        const orgAccess = await checkOrgAccess(supabaseAdmin, auth.user!.id, boostRow.org_id);
        if (orgAccess.error) {
          return new Response(JSON.stringify({ error: orgAccess.error }), {
            status: 403,
            headers: { ...corsH, 'Content-Type': 'application/json' },
          });
        }
      }
    }

    // --- ACOES SIMETRICAS (73-001): resume | cancel ---
    if (action === 'resume' && boostIdFromBody) {
      // paused -> running + kick
      const { data: rows } = await supabaseAdmin
        .from('boosts_crmecoup')
        .update({ status: 'running' })
        .eq('id', boostIdFromBody)
        .eq('status', 'paused')
        .select('id');

      if (!rows?.length) {
        return new Response(JSON.stringify({ error: 'Impulso não está pausado' }), {
          status: 409,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }

      // kick best-effort
      const kick = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/boosts-process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        },
        body: JSON.stringify({ boost_id: boostIdFromBody }),
      }).catch((e) => console.warn('[boosts-process] resume kick failed (ok):', e));

      // @ts-expect-error — EdgeRuntime existe no Supabase Edge Runtime mas não no type stub
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(kick);

      return new Response(JSON.stringify({ success: true, message: 'Impulso retomado com sucesso' }), {
        headers: { ...corsH, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'cancel' && boostIdFromBody) {
      // Chama RPC cancel_boost (running/paused/draft -> cancelled, pending -> skipped)
      const { data: cancelled, error: cancelErr } = await supabaseAdmin
        .rpc('cancel_boost', { p_boost_id: boostIdFromBody });

      if (cancelErr) {
        return new Response(JSON.stringify({ error: cancelErr.message }), {
          status: 500,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }

      if (!cancelled) {
        return new Response(JSON.stringify({ error: 'Impulso não pode ser cancelado no estado atual' }), {
          status: 409,
          headers: { ...corsH, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ success: true, message: 'Impulso cancelado com sucesso' }), {
        headers: { ...corsH, 'Content-Type': 'application/json' },
      });
    }

    // --- TICK DE PROCESSAMENTO (comportamento default — intacto) ---
    const t0 = Date.now();
    let processedBoosts = 0;
    let totalLeadsOk = 0;
    let totalLeadsFailed = 0;

    // Determinar quais boosts processar
    let boostIds: string[];

    if (boostIdFromBody) {
      boostIds = [boostIdFromBody];
    } else {
      const { data: running } = await supabaseAdmin
        .from('boosts_crmecoup')
        .select('id')
        .eq('status', 'running')
        .order('started_at', { ascending: true })
        .limit(2);
      boostIds = (running ?? []).map((b: { id: string }) => b.id);
    }

    console.log(`[boosts-process] boosts a processar: ${boostIds.length}`, boostIds);

    for (const id of boostIds) {
      if (Date.now() - t0 > BUDGET_MS) {
        console.log('[boosts-process] budget esgotado antes de processar boost', id);
        break;
      }

      // a. Fail stale leads (processing ha >5min)
      await supabaseAdmin.rpc('fail_stale_boost_leads', { p_boost_id: id });

      // b. Buscar boost e verificar status
      const { data: boost } = await supabaseAdmin
        .from('boosts_crmecoup')
        .select('id, org_id, automation_id, config, status')
        .eq('id', id)
        .maybeSingle();

      if (!boost || boost.status !== 'running') {
        console.log(`[boosts-process] boost ${id} nao esta running (status=${boost?.status}), skip`);
        continue;
      }

      // Ler flag da org deste boost
      const unified = boost.org_id ? await isUnifiedEngineEnabled(supabaseAdmin, boost.org_id) : false;

      if (unified) {
        // Re-enfileirar leads failed com backoff (max 3 tentativas, 2min por attempt)
        const requeued = await supabaseAdmin.rpc('retry_failed_boost_leads', {
          p_boost_id: id,
          p_max_attempts: 3,
        });
        if ((requeued.data ?? 0) > 0) {
          console.log(`[boosts-process] boost ${id}: ${requeued.data} leads re-enfileirados`);
        }
      }

      // c. Verificar automacao
      if (!boost.automation_id) {
        await failBoost(supabaseAdmin, id, 'automation_id nao configurado');
        await supabaseAdmin.rpc('recount_boost_progress', { p_boost_id: id });
        continue;
      }

      const { data: auto } = await supabaseAdmin
        .from('automations_crmecoup')
        .select('id, is_active')
        .eq('id', boost.automation_id)
        .maybeSingle();

      if (!auto?.is_active) {
        await failBoost(supabaseAdmin, id, 'automacao inativa ou removida');
        await supabaseAdmin.rpc('recount_boost_progress', { p_boost_id: id });
        continue;
      }

      // d. Claim lote de leads
      const batchSize = Math.min(Math.max(Number(boost.config?.batch_size) || 10, 1), 50);
      const delayMs = Math.min(Math.max(Number(boost.config?.delay_between_ms) || 2000, 0), 30_000);

      const { data: leads, error: claimErr } = await supabaseAdmin.rpc('claim_boost_leads', {
        p_boost_id: id,
        p_batch: batchSize,
      });

      if (claimErr) {
        console.error(`[boosts-process] claim_boost_leads error para boost ${id}:`, claimErr.message);
        continue;
      }

      const leadList = (leads ?? []) as Array<{ id: string; contact_id: string; attempts?: number }>;
      console.log(`[boosts-process] boost ${id}: ${leadList.length} leads claimados (batch=${batchSize})`);

      if (leadList.length === 0) {
        // Sem leads pending — recount para completar se for o caso
        await supabaseAdmin.rpc('recount_boost_progress', { p_boost_id: id });
        continue;
      }

      let leadsOkThisBoost = 0;
      let leadsFailedThisBoost = 0;

      // e. Processar leads
      for (const lead of leadList) {
        if (Date.now() - t0 > BUDGET_MS) {
          console.log(`[boosts-process] budget esgotado durante boost ${id}; lead ${lead.id} ficara como 'processing' e sera retomado via stale-handler`);
          break;
        }

        // Buscar contato completo com filtro de org (defesa em profundidade: nunca processar contato de outra org)
        const { data: contact } = await supabaseAdmin
          .from('contacts_crmecoup')
          .select('*')
          .eq('id', lead.contact_id)
          .eq('org_id', boost.org_id)
          .maybeSingle();

        if (!contact) {
          // Checar se o contato existe em outra org (para log correto)
          const { data: contactAnyOrg } = await supabaseAdmin
            .from('contacts_crmecoup')
            .select('id, org_id')
            .eq('id', lead.contact_id)
            .maybeSingle();
          if (contactAnyOrg && contactAnyOrg.org_id !== boost.org_id) {
            await markLeadFailed(supabaseAdmin, lead.id, 'contact_org_mismatch', lead.attempts ?? 0, unified);
            console.warn(`[boosts-process] lead ${lead.id} skipped: contact_org_mismatch (contact.org_id=${contactAnyOrg.org_id}, boost.org_id=${boost.org_id})`);
          } else {
            await markLead(supabaseAdmin, lead.id, 'skipped', 'contato inexistente');
          }
          leadsFailedThisBoost++;
          continue;
        }

        // COMPLIANCE (LGPD/anti-spam): boost = outreach em massa → respeita opt-out.
        // Se o telefone entrou na lista de supressao, PULA o lead (a automacao do boost
        // dispararia send_message). Direcao segura: so pula, nunca envia. Espelha o #253
        // (campanhas). NAO afeta envios 1:1 da automacao (o check vive aqui, no caminho bulk).
        if (contact.phone) {
          // Match por VARIAÇÕES (não exact-match): formatos de phone divergem (+55/sem 55/9º
          // dígito) entre contato e suppression_list. getPhoneVariations cobre os formatos.
          const { data: suppressed } = await supabaseAdmin
            .from('suppression_list_crmecoup')
            .select('id')
            .eq('org_id', boost.org_id)
            .in('phone', getPhoneVariations(contact.phone as string))
            .limit(1)
            .maybeSingle();
          if (suppressed) {
            await markLead(supabaseAdmin, lead.id, 'skipped', 'opt-out (suppression)');
            console.log(`🚫 [boosts-process] lead ${lead.id} phone=${contact.phone} suprimido (opt-out) — pulado, nao enviado`);
            continue;
          }
        }

        try {
          const { error: execErr } = await supabaseAdmin.functions.invoke('automation-executor', {
            body: {
              automation_id: boost.automation_id,
              trigger_data: {
                trigger_type: 'boost',
                boost_id: id,
                contact_id: contact.id,
                org_id: boost.org_id,
              },
              context: { contact },
            },
          });

          if (execErr) {
            throw new Error(execErr.message ?? 'executor error');
          }

          await markLead(supabaseAdmin, lead.id, 'success', null);
          leadsOkThisBoost++;
          totalLeadsOk++;
        } catch (e) {
          const msg = sanitizeError(e);
          console.error(`[boosts-process] lead ${lead.id} failed:`, e instanceof Error ? e.message : e);
          if (unified) {
            // Flag ON: backoff com attempts++
            await markLeadFailed(supabaseAdmin, lead.id, msg, lead.attempts ?? 0, true);
          } else {
            // Flag OFF: comportamento atual
            await markLead(supabaseAdmin, lead.id, 'failed', msg);
          }
          leadsFailedThisBoost++;
          totalLeadsFailed++;
        }

        // Delay entre leads (respeitando budget restante)
        if (delayMs > 0) {
          const remaining = BUDGET_MS - (Date.now() - t0);
          if (remaining > 0) {
            await new Promise(r => setTimeout(r, Math.min(delayMs, remaining)));
          }
        }
      }

      // Recount apos lote (pode marcar boost 'completed' se nao ha mais pending)
      await supabaseAdmin.rpc('recount_boost_progress', { p_boost_id: id });

      processedBoosts++;
      console.log(`[boosts-process] boost ${id} lote concluido: ok=${leadsOkThisBoost}, failed=${leadsFailedThisBoost}`);
    }

    const elapsed = Date.now() - t0;
    console.log(`[boosts-process] tick concluido em ${elapsed}ms, boosts=${processedBoosts}, ok=${totalLeadsOk}, failed=${totalLeadsFailed}`);

    return new Response(
      JSON.stringify({ processed_boosts: processedBoosts, leads_ok: totalLeadsOk, leads_failed: totalLeadsFailed, elapsed_ms: elapsed }),
      { status: 200, headers: { ...corsH, 'Content-Type': 'application/json' } },
    );
  } catch (e) {
    console.error('[boosts-process] erro inesperado:', e);
    return new Response(
      JSON.stringify({ error: sanitizeError(e) }),
      { status: 500, headers: { ...corsH, 'Content-Type': 'application/json' } },
    );
  }
});
