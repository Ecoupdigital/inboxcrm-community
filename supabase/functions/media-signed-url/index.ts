import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { getCorsHeaders } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { verifyJWT, checkOrgAccess } from '../_shared/auth.ts';

// Fase 83-01: signed URL server-side para mídia do bucket media-files.
// O bucket é/será privado; a policy de storage org-escopada está MORTA para o path
// atual (media/whatsapp/full/..., sem org_id), então a autorização é feita AQUI:
// o caller precisa ser membro da org DA MENSAGEM. O path é derivado do media_url já
// gravado (URL pública do nosso bucket) — sem coluna nova nem mudança no webhook.
// So leitura (REGRA DE OURO: nenhum envio).

const BUCKET = 'media-files';
const TTL_SECONDS = 3600;
// Prefixos que a edge pode assinar — não assina objeto arbitrário do bucket.
// media/whatsapp/ : mídia recebida/enviada pelo webhook do WhatsApp.
// templates/      : anexo de message template (ECO-124).
const ALLOWED_PATH_PREFIXES = ['media/whatsapp/', 'templates/'];
const PUBLIC_PREFIX = '/storage/v1/object/public/media-files/';

Deno.serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'));
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsH });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsH, 'Content-Type': 'application/json' } });

  try {
    const auth = await verifyJWT(req);
    if (auth.error || !auth.user || !auth.supabaseAdmin) {
      return json({ error: auth.error || 'Unauthorized' }, 401);
    }

    const { message_id } = (await req.json().catch(() => ({}))) as { message_id?: string };
    if (!message_id) {
      return json({ error: 'Campo obrigatorio: message_id' }, 400);
    }

    const { data: msg, error: msgErr } = await auth.supabaseAdmin
      .from('messages_crmecoup')
      .select('org_id, media_url')
      .eq('id', message_id)
      .maybeSingle();

    if (msgErr || !msg) {
      return json({ error: 'Mensagem nao encontrada' }, 404);
    }

    // Autorizacao: caller precisa ser membro da org da mensagem (ou super admin).
    const access = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, msg.org_id as string);
    if (access.error) {
      return json({ error: 'Sem acesso a esta mensagem' }, 403);
    }

    const mediaUrl = (msg.media_url as string | null) ?? null;
    if (!mediaUrl) {
      return json({ error: 'Mensagem sem midia' }, 404);
    }

    // SEGURANÇA: media_url é um campo GRAVÁVEL pelo cliente. Não assinar URL arbitrária.
    // Só deriva o path se a URL aponta para o NOSSO bucket público (host correto + prefixo),
    // sob o prefixo de mídia do WhatsApp, sem traversal. Caso contrário NÃO assina (sem
    // passthrough de URL externa -> evita refletor/SSRF-no-cliente).
    // RESIDUAL CONHECIDO (RV-001): como os objetos NÃO têm org_id no path (media/whatsapp/full/...),
    // esta autorização ("membro da org da mensagem") não vincula o objeto ao tenant. O fechamento
    // total do IDOR cross-tenant exige org-namespacing do path (mover objetos p/ media/whatsapp/{org}/...) —
    // PRÉ-REQUISITO BLOQUEANTE do flip 83-02. Enquanto o bucket é público (83-01 aditivo), isto NÃO
    // piora a exposição atual ("qualquer um com a URL").
    const supabaseHost = (() => {
      try { return new URL(Deno.env.get('SUPABASE_URL') ?? '').host; } catch { return ''; }
    })();

    let path: string | null = null;
    try {
      const u = new URL(mediaUrl);
      if (supabaseHost && u.host === supabaseHost && u.pathname.startsWith(PUBLIC_PREFIX)) {
        path = decodeURIComponent(u.pathname.slice(PUBLIC_PREFIX.length));
      }
    } catch {
      // media_url não é URL absoluta válida
    }

    if (!path || path.includes('..') || path.includes('//') || !ALLOWED_PATH_PREFIXES.some((p) => path!.startsWith(p))) {
      return json({ error: 'Midia nao elegivel para signed URL' }, 422);
    }

    // Mídia de template É org-namespaced (templates/{org_id}/...): a edge é o único portão
    // de leitura quando a Fase 83 privatizar o bucket, então amarra o objeto ao tenant da
    // mensagem aqui (sem isso, templates/{outra_org}/... viraria leitura cross-tenant).
    // Para media/whatsapp/ fica como está (resíduo RV-001 conhecido, fechado no org-namespacing
    // da Fase 83 — não mexer agora).
    if (path.startsWith('templates/')) {
      const pathOrg = path.split('/')[1];
      if (!pathOrg || pathOrg !== msg.org_id) {
        return json({ error: 'forbidden: template media org mismatch' }, 403);
      }
    }

    const { data: signed, error: signErr } = await auth.supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUrl(path, TTL_SECONDS);

    if (signErr || !signed?.signedUrl) {
      console.warn('media-signed-url: createSignedUrl falhou:', signErr?.message);
      // O hook cai no fallback client-side p/ media_url (público ainda resolve pré-flip).
      return json({ error: 'Falha ao assinar midia' }, 502);
    }

    return json({ url: signed.signedUrl, signed: true, expires_in: TTL_SECONDS });
  } catch (error) {
    console.error('Error in media-signed-url:', error);
    return json({ error: sanitizeError(error) }, 500);
  }
});
