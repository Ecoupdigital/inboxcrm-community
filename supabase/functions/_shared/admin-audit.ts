/**
 * Helper unificado pra log em admin_audit_log_crmecoup.
 *
 * Usado por admin-reseller-action, admin-reseller-bulk-action, e outras
 * admin-* Edge Functions que mutam resellers/orgs.
 *
 * **Non-blocking:** em caso de erro de insert (RLS, schema drift, DB down)
 * apenas console.error — NUNCA falha a Edge Function que o chama. Audit
 * log e observabilidade, nao correctness path.
 *
 * A tabela `admin_audit_log_crmecoup` possui sync trigger
 * `trg_aal_sync_columns` que espelha os campos novos (actor_user_id,
 * target_org_id, before_jsonb, after_jsonb, ip) para os campos legacy
 * (admin_user_id, resource_id, old_value, new_value, ip_address) — entao
 * o INSERT precisa apenas dos campos novos + action.
 *
 * Ref: Fase 24-05 WL-24-05
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AdminAuditInput {
  /**
   * UUID do super_admin que executou a acao (auth.user.id).
   */
  actor_user_id: string;

  /**
   * UUID da org alvo. NULL aceito pra acoes globais (ex: bulk sobre
   * multiplos orgs, ou acoes sem target especifico).
   */
  target_org_id?: string | null;

  /**
   * Nome curto da acao (max 128 chars). Convencao snake_case:
   * 'impersonate', 'change_plan', 'cancel', 'reactivate',
   * 'resend_magic_link', 'flag_email_invalid', 'unflag_email_invalid',
   * 'bulk_action', etc.
   */
  action: string;

  /**
   * Estado antes da acao (JSON serializable). Ex: { billing_status: 'active' }
   */
  before?: Record<string, unknown> | null;

  /**
   * Estado depois da acao (JSON serializable). Ex: { billing_status: 'canceled' }
   */
  after?: Record<string, unknown> | null;

  /**
   * Motivo livre (max 1000 chars, truncado). Para acoes destrutivas
   * (cancel, change_plan) e obrigatorio via validacao na Edge Function.
   */
  reason?: string | null;

  /**
   * Request da Edge Function — usado pra extrair ip + user_agent.
   * Se ausente, esses campos ficam NULL.
   */
  request?: Request;
}

export interface AdminAuditResult {
  /** ID da row inserida (null se insert falhou). */
  id: string | null;
  /** Mensagem de erro (null em sucesso). */
  error: string | null;
}

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

/**
 * Extrai ip valido (INET) do header x-forwarded-for. Retorna null se invalido.
 * Aceita formatos IPv4 "1.2.3.4" e IPv6 "::1". Se header tem multiplos ips
 * separados por virgula, pega o primeiro.
 */
function extractIp(req?: Request): string | null {
  if (!req) return null;
  const raw = req.headers.get('x-forwarded-for');
  if (!raw) return null;
  const first = raw.split(',')[0]?.trim();
  if (!first) return null;
  // Validacao basica: IPv4 dotted quad ou IPv6 com : (deixa PostgreSQL validar)
  if (!/^[0-9a-fA-F.:]+$/.test(first)) return null;
  return first;
}

function extractUserAgent(req?: Request): string | null {
  if (!req) return null;
  const ua = req.headers.get('user-agent');
  if (!ua) return null;
  return ua.slice(0, 500);
}

/**
 * Registra uma acao admin no `admin_audit_log_crmecoup`.
 *
 * **Non-throwing**: em qualquer falha (insert error, exception, etc) apenas
 * console.error e retorna `{ id: null, error: "..." }`. NUNCA lanca excecao.
 *
 * @param supabaseAdmin Client com service_role (bypass RLS).
 * @param input Dados da acao a registrar.
 * @returns `{ id, error }` — id preenchido em sucesso, error preenchido em falha.
 */
export async function logAdminAction(
  supabaseAdmin: SupabaseClient,
  input: AdminAuditInput,
): Promise<AdminAuditResult> {
  try {
    const action = input.action.slice(0, 128);
    const reason = input.reason ? input.reason.slice(0, 1000) : null;
    const ip = extractIp(input.request);
    const userAgent = extractUserAgent(input.request);

    const { data, error } = await supabaseAdmin
      .from('admin_audit_log_crmecoup')
      .insert({
        actor_user_id: input.actor_user_id,
        target_org_id: input.target_org_id ?? null,
        action,
        before_jsonb: input.before ?? null,
        after_jsonb: input.after ?? null,
        reason,
        ip,
        user_agent: userAgent,
      })
      .select('id')
      .maybeSingle();

    if (error) {
      console.error(
        '[admin-audit] insert failed (non-blocking):',
        { action, target: input.target_org_id, err: error.message },
      );
      return { id: null, error: error.message };
    }
    return { id: (data as { id?: string } | null)?.id || null, error: null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      '[admin-audit] unexpected (non-blocking):',
      { action: input.action, err: msg },
    );
    return { id: null, error: msg };
  }
}
