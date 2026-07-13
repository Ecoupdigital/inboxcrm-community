// supabase/functions/_shared/resend-client.ts
/**
 * Helper Resend compartilhado.
 *
 * Uso:
 *   import { sendEmail } from '../_shared/resend-client.ts';
 *   import { MagicLinkEmail } from '../_shared/emails/MagicLinkEmail.tsx';
 *   await sendEmail({
 *     to: 'user@example.com',
 *     subject: 'seu acesso ao inboxcrm',
 *     react: MagicLinkEmail({ loginUrl: '...', userEmail: '...', planName: 'starter' }),
 *   });
 *
 * Fail-fast se RESEND_API_KEY ausente. Renderiza React Email para HTML inline
 * via @react-email/render renderAsync antes do POST.
 *
 * Ref: Fase 23 / WL-23-01
 */

import { renderAsync } from 'npm:@react-email/render@0.0.12';
import type { ReactElement } from 'npm:react@18.3.1';

const RESEND_API_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'ecoup <no-reply@ecoup.digital>';

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  react: ReactElement;
  /** Default 'ecoup <no-reply@ecoup.digital>' */
  from?: string;
  /** Reply-To opcional (ex: suporte@ecoup.digital) */
  replyTo?: string;
  /** Tags opcionais pra filtrar em Resend dashboard */
  tags?: Array<{ name: string; value: string }>;
}

export interface ResendResponse {
  id: string;
  from: string;
  to: string[];
  created_at: string;
}

export async function sendEmail(opts: SendEmailOptions): Promise<ResendResponse> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    throw new Error('RESEND_API_KEY env var is not set');
  }

  // Renderiza React Email TSX para HTML inline-styled
  const html = await renderAsync(opts.react, { pretty: false });

  const payload: Record<string, unknown> = {
    from: opts.from || DEFAULT_FROM,
    to: Array.isArray(opts.to) ? opts.to : [opts.to],
    subject: opts.subject,
    html,
  };
  if (opts.replyTo) payload.reply_to = opts.replyTo;
  if (opts.tags && opts.tags.length > 0) payload.tags = opts.tags;

  const res = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const snippet = JSON.stringify(data).slice(0, 500);
    throw new Error(`Resend send failed: ${res.status} ${snippet}`);
  }

  return data as ResendResponse;
}
