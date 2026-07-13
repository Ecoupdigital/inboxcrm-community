// supabase/functions/cnpj-lookup/index.ts
// ============================================================================
// Fase 92 (Plano 92-05): Validacao cadastral por CNPJ (clausula 01.d)
// ============================================================================
// Consulta server-side na BrasilAPI (gratuita, sem API key). O CNPJ digitado
// pelo vendedor NUNCA e enviado direto de um fetch no browser: sempre por
// aqui, pra nao expor o cliente a CORS/rate-limit de terceiro e pra validar
// o digito verificador antes de gastar a chamada externa.
//
// Auth: verifyJWTOrCron (aceita JWT de usuario ou service role interno) +
// checkOrgAccess quando chamado por usuario. Rate limit 30/min por org.
// ============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { verifyJWTOrCron, checkOrgAccess } from '../_shared/auth.ts';
import { getCorsHeaders, handleCors, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { sanitizeError } from '../_shared/sanitize-error.ts';
import { checkRateLimitPg, rateLimitExceededResponse } from '../_shared/rate-limit-pg.ts';

interface CnpjLookupRequest {
  org_id: string;
  cnpj: string;
}

interface BrasilApiCnpjResponse {
  razao_social?: string;
  nome_fantasia?: string;
  descricao_situacao_cadastral?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  municipio?: string;
  uf?: string;
  cep?: string;
  ddd_telefone_1?: string;
}

/** Remove tudo que nao e digito; retorna null se nao sobrarem exatamente 14. */
function normalizeCnpj(input: string): string | null {
  const digits = (input || '').replace(/\D/g, '');
  return digits.length === 14 ? digits : null;
}

/** Valida os 2 digitos verificadores (algoritmo oficial, pesos 5..2,9..2 e 6..2,9..2). */
function isValidCnpj(input: string): boolean {
  const cnpj = normalizeCnpj(input);
  if (!cnpj) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false; // 14 digitos iguais
  const calc = (base: string, weights: number[]) => {
    const sum = base.split('').reduce((acc, d, i) => acc + Number(d) * weights[i], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calc(cnpj.slice(0, 12), w1);
  const d2 = calc(cnpj.slice(0, 13), w2);
  return d1 === Number(cnpj[12]) && d2 === Number(cnpj[13]);
}

serve(async (req) => {
  const origin = req.headers.get('origin');
  const corsHeaders = getCorsHeaders(origin);

  const preflight = handleCors(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse('Method not allowed', 405, origin);
  }

  try {
    // -------------------------------------------------------------------
    //  AUTH: JWT de usuario ou service role interno (chamada por trigger)
    // -------------------------------------------------------------------
    const auth = await verifyJWTOrCron(req);
    if (auth.error || !auth.supabaseAdmin) {
      return errorResponse(auth.error, 401, origin);
    }

    const body = (await req.json().catch(() => ({}))) as Partial<CnpjLookupRequest>;
    const { org_id, cnpj } = body;

    if (!org_id || !cnpj) {
      return errorResponse('Missing required fields: org_id, cnpj', 400, origin);
    }

    // -------------------------------------------------------------------
    //  ORG ACCESS: so exigida quando quem chama e um usuario (JWT)
    // -------------------------------------------------------------------
    if (auth.source === 'jwt' && auth.user) {
      const orgAccess = await checkOrgAccess(auth.supabaseAdmin, auth.user.id, org_id);
      if (orgAccess.error) {
        return errorResponse(orgAccess.error, 403, origin);
      }
    }

    // -------------------------------------------------------------------
    //  RATE LIMIT: 30/min por org
    // -------------------------------------------------------------------
    const rl = await checkRateLimitPg(auth.supabaseAdmin, org_id, 'cnpj-lookup', {
      limit: 30,
      windowSeconds: 60,
    });
    if (!rl.allowed) return rateLimitExceededResponse(rl, corsHeaders);

    // -------------------------------------------------------------------
    //  VALIDACAO DV: nunca gastar a chamada externa com CNPJ invalido
    // -------------------------------------------------------------------
    const normalized = normalizeCnpj(cnpj);
    if (!normalized || !isValidCnpj(normalized)) {
      return errorResponse('CNPJ inválido', 400, origin);
    }

    // -------------------------------------------------------------------
    //  CONSULTA BRASILAPI (server-side, timeout 10s)
    // -------------------------------------------------------------------
    console.log(`🚀 [cnpj-lookup] consultando CNPJ ${normalized} (org=${org_id})`);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    let apiResponse: Response;
    try {
      apiResponse = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${normalized}`, {
        signal: controller.signal,
      });
    } catch (fetchErr) {
      console.error('❌ [cnpj-lookup] falha na chamada BrasilAPI:', fetchErr);
      return errorResponse('Consulta cadastral indisponível no momento', 502, origin);
    } finally {
      clearTimeout(timeout);
    }

    if (apiResponse.status === 404) {
      console.warn(`⚠️ [cnpj-lookup] CNPJ ${normalized} não encontrado na Receita`);
      return errorResponse('CNPJ não encontrado na Receita', 404, origin);
    }

    if (!apiResponse.ok) {
      console.error(`❌ [cnpj-lookup] BrasilAPI respondeu ${apiResponse.status}`);
      return errorResponse('Consulta cadastral indisponível no momento', 502, origin);
    }

    const data = (await apiResponse.json()) as BrasilApiCnpjResponse;

    console.log(`✅ [cnpj-lookup] CNPJ ${normalized} encontrado: ${data.razao_social ?? '(sem razão social)'}`);

    return jsonResponse(
      {
        success: true,
        cnpj: normalized,
        razao_social: data.razao_social ?? null,
        nome_fantasia: data.nome_fantasia ?? null,
        situacao: data.descricao_situacao_cadastral ?? null,
        endereco: {
          logradouro: data.logradouro ?? null,
          numero: data.numero ?? null,
          complemento: data.complemento ?? null,
          bairro: data.bairro ?? null,
          municipio: data.municipio ?? null,
          uf: data.uf ?? null,
          cep: data.cep ?? null,
        },
        telefone: data.ddd_telefone_1 || null,
      },
      200,
      origin,
    );
  } catch (e) {
    console.error('❌ [cnpj-lookup] erro inesperado:', e);
    return errorResponse(sanitizeError(e), 500, origin);
  }
});
