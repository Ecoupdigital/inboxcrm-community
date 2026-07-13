/* eslint-disable @typescript-eslint/no-explicit-any -- config_json e JSONB dinamico */
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWTOrCron } from '../_shared/auth.ts';
import { encryptApiKey } from '../_shared/crypto.ts';
import { tokenSha256 } from '../_shared/uaz-channel.ts';

// Fase 82-03: backfill idempotente dos tokens UazAPI legados.
// Cifra config_json.token (plaintext) -> config_json.token_encrypted (campo SEPARADO)
// + popula token_sha256 + is_token_encrypted. NAO purga o token plaintext por padrao
// (rede de seguranca ate o owner validar envio/recebimento). Purge e passo separado (--purge).
//
// ADITIVO: os leitores (82-01 getUazToken) ja preferem token_encrypted e caem no legado;
// a resolucao do webhook ainda casa por token plaintext (intacto). Rodar isto NAO muda
// comportamento de caminho ao vivo nenhum ate o switch owner-supervised (purge + resolucao
// por token_sha256). Owner-invocada (super_admin ou CRON_SECRET); nunca membro comum.
//
// REGRA DE OURO: nenhum envio de WhatsApp aqui. So leitura/escrita de config_json.

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsH, 'Content-Type': 'application/json' } });

  try {
    // --- Auth: super_admin (JWT) OU CRON_SECRET/service_role (interno). Nunca membro comum. ---
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return json({ error: auth.error || 'Unauthorized' }, 401);
    }
    const admin = auth.supabaseAdmin;

    if (auth.source === 'jwt') {
      if (!auth.user) return json({ error: 'Unauthorized' }, 401);
      const { data: sa } = await admin
        .from('super_admins_crmecoup')
        .select('id')
        .eq('user_id', auth.user.id)
        .eq('is_active', true)
        .maybeSingle();
      if (!sa) return json({ error: 'Apenas super admin pode rodar o backfill' }, 403);
    }
    // source 'cron' | 'service_role' => invocacao interna confiavel.

    const parsed = await req.json().catch(() => ({}));
    const dryRun = (parsed as { dry_run?: boolean }).dry_run === true;
    const purge = (parsed as { purge?: boolean }).purge === true;

    // --- Carregar canais UazAPI (counts pequenos; filtra presenca de token em JS) ---
    const { data: channels, error: chErr } = await admin
      .from('channels_crmecoup')
      .select('id, config_json')
      .ilike('provider', '%uaz%');

    if (chErr) {
      return json({ error: 'Falha ao carregar canais', details: chErr.message }, 500);
    }

    const rows = (channels ?? []) as Array<{ id: string; config_json: Record<string, unknown> | null }>;

    let scanned = 0;
    let encrypted = 0;
    let purged = 0;
    let skipped = 0;
    let withPlaintext = 0;
    let alreadyEncrypted = 0;
    const errors: Array<{ id: string; error: string }> = [];

    for (const ch of rows) {
      const cfg = (ch.config_json ?? {}) as Record<string, unknown>;
      const hasToken = typeof cfg.token === 'string' && (cfg.token as string).length > 0;
      const isEnc = cfg.is_token_encrypted === true;
      if (!hasToken && !isEnc) continue; // canal sem credencial — ignora
      scanned++;
      if (hasToken) withPlaintext++;
      if (isEnc) alreadyEncrypted++;

      // ---- Modo PURGE (passo separado, pos-validacao): remove o token plaintext ----
      if (purge) {
        if (isEnc && hasToken) {
          if (dryRun) { purged++; continue; }
          const nextCfg = { ...cfg };
          delete (nextCfg as Record<string, unknown>).token;
          const { error: upErr } = await admin
            .from('channels_crmecoup')
            .update({ config_json: nextCfg })
            .eq('id', ch.id);
          if (upErr) { errors.push({ id: ch.id, error: upErr.message }); continue; }
          purged++;
        } else {
          skipped++;
        }
        continue;
      }

      // ---- Modo ENCRYPT (default): cifra + sha256 + flag, idempotente pela flag ----
      if (isEnc) { skipped++; continue; } // ja cifrado — pula (sem double-encrypt)
      if (!hasToken) { skipped++; continue; }

      if (dryRun) { encrypted++; continue; } // dry-run: so conta quantos seriam cifrados

      try {
        const plaintext = cfg.token as string;
        const enc = await encryptApiKey(plaintext);
        const h = await tokenSha256(plaintext);
        const nextCfg = {
          ...cfg,
          token_encrypted: enc,
          token_sha256: h,
          is_token_encrypted: true,
          // token plaintext PRESERVADO de proposito (rede ate o purge separado).
        };
        const { error: upErr } = await admin
          .from('channels_crmecoup')
          .update({ config_json: nextCfg })
          .eq('id', ch.id);
        if (upErr) { errors.push({ id: ch.id, error: upErr.message }); continue; }
        encrypted++;
      } catch (e) {
        errors.push({ id: ch.id, error: sanitizeError(e) });
      }
    }

    return json({
      ok: errors.length === 0,
      mode: purge ? 'purge' : 'encrypt',
      dry_run: dryRun,
      scanned,
      with_plaintext: withPlaintext,
      already_encrypted: alreadyEncrypted,
      encrypted,
      purged,
      skipped,
      errors,
    });
  } catch (error) {
    console.error('Error in uazapi-token-backfill:', error);
    return json({ error: sanitizeError(error) }, 500);
  }
});
