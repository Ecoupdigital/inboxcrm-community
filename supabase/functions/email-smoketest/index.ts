// supabase/functions/email-smoketest/index.ts
// ============================================================================
// Fase 23 (Plano 23-01): Smoketest dos 4 templates transacionais Resend
// ============================================================================
// - verify_jwt = false (auth manual via verifyJWT + super_admin gate)
// - Somente super_admin pode chamar (previne abuso mesmo com JWT valido)
// - Aceita body { template: 'magic_link'|'kyc_approved'|'kyc_rejected'|'overage', to? }
// - Renderiza template React Email via sendEmail() + POST pra Resend
// - Retorna response do Resend {id, from, to, created_at}
// ============================================================================

import 'https://deno.land/x/xhr@0.1.0/mod.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { verifyJWT } from '../_shared/auth.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { sendEmail } from '../_shared/resend-client.ts';
import { MagicLinkEmail } from '../_shared/emails/MagicLinkEmail.tsx';
import { KycStatusEmail } from '../_shared/emails/KycStatusEmail.tsx';
import { OverageWarningEmail } from '../_shared/emails/OverageWarningEmail.tsx';

interface SmoketestBody {
  template?: string;
  to?: string;
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const preflight = handleCors(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, origin);

  try {
    // --- AUTH: JWT valido + super_admin ---
    const auth = await verifyJWT(req);
    if (auth.error || !auth.user) {
      return errorResponse('Unauthorized', 401, origin);
    }

    // Gate por super_admin (service_role JWT passa pelo verifyJWT mas nao cai aqui direto;
    // exigimos super_admin row porque service_role key nao deve ser usado de frontend).
    const { data: isSa, error: saErr } = await auth.supabaseAdmin.rpc(
      'is_super_admin_crmecoup',
      { user_id_param: auth.user.id }
    );
    if (saErr) {
      console.error('[email-smoketest] is_super_admin check failed:', saErr.message);
      return errorResponse('super admin check failed', 500, origin);
    }
    if (!isSa) {
      return errorResponse('Forbidden: super_admin required', 403, origin);
    }

    const body: SmoketestBody = await req.json().catch(() => ({}));
    const template = (body.template || '').toLowerCase();
    const recipient = (body.to && body.to.trim()) || 'delivered@resend.dev';

    let result;
    if (template === 'magic_link') {
      result = await sendEmail({
        to: recipient,
        subject: '[smoketest] seu acesso ao inboxcrm',
        react: MagicLinkEmail({
          loginUrl: 'https://inboxcrm.com.br/auth/accept?token=smoketest',
          userEmail: recipient,
          planName: 'starter',
        }),
      });
    } else if (template === 'kyc_approved') {
      result = await sendEmail({
        to: recipient,
        subject: '[smoketest] seus documentos foram aprovados',
        react: KycStatusEmail({
          status: 'approved',
          group: 'documentation',
          userEmail: recipient,
          orgName: 'Org Smoketest',
          kycUrl: 'https://inboxcrm.com.br/reseller/billing/subaccount',
        }),
      });
    } else if (template === 'kyc_rejected') {
      result = await sendEmail({
        to: recipient,
        subject: '[smoketest] documentos rejeitados',
        react: KycStatusEmail({
          status: 'rejected',
          group: 'documentation',
          userEmail: recipient,
          orgName: 'Org Smoketest',
          rejectReason: 'foto do documento ilegivel',
          kycUrl: 'https://inboxcrm.com.br/reseller/billing/subaccount',
        }),
      });
    } else if (template === 'overage') {
      result = await sendEmail({
        to: recipient,
        subject: '[smoketest] sua assinatura sera suspensa',
        react: OverageWarningEmail({
          userEmail: recipient,
          orgName: 'Org Smoketest',
          daysUntilSuspension: 3,
          overdueValueReais: 197.0,
          billingUrl: 'https://inboxcrm.com.br/reseller/subscription',
        }),
      });
    } else {
      return errorResponse(
        'invalid template; expected magic_link|kyc_approved|kyc_rejected|overage',
        400,
        origin
      );
    }

    return jsonResponse(result, 200, origin);
  } catch (e) {
    console.error('[email-smoketest]', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});
